"use client";
/**
 * USB printing with WebUSB (Chrome on Android / ChromeOS, and desktop Chrome
 * when no OS driver holds the printer). Sends raw ESC/POS bytes.
 */

export const usbSupported = () => typeof navigator !== "undefined" && "usb" in navigator;

/** Ask the user to pick the printer (shows Chrome's device chooser). */
export async function choosePrinter(showAll = false): Promise<USBDevice> {
  return navigator.usb.requestDevice({ filters: showAll ? [] : [{ classCode: 7 }] });
}

/**
 * Chrome on Android forgets a USB printer whenever it is unplugged, the tablet
 * sleeps or Chrome restarts. Reconnecting shows the chooser with only the
 * saved printer in it, so it's one tap. (Needs a tap: browsers never allow it silently.)
 */
export async function reconnectPrinter(saved?: { vendorId: number; productId: number } | null): Promise<USBDevice> {
  return navigator.usb.requestDevice({ filters: saved ? [{ vendorId: saved.vendorId, productId: saved.productId }] : [{ classCode: 7 }] });
}

/** Is the saved printer usable right now (allowed and plugged in)? */
export async function printerLinked(saved: { vendorId: number; productId: number; serialNumber?: string | null } | null): Promise<boolean> {
  if (!usbSupported() || !saved) return false;
  const devices = await navigator.usb.getDevices();
  return devices.some((d) => d.vendorId === saved.vendorId && d.productId === saved.productId && (!saved.serialNumber || d.serialNumber === saved.serialNumber));
}

/** A printer this site was already allowed to use, matching the saved one if any. */
export async function rememberedPrinter(saved?: { vendorId: number; productId: number; serialNumber?: string | null } | null): Promise<USBDevice | null> {
  if (!usbSupported()) return null;
  const devices = await navigator.usb.getDevices();
  if (saved) {
    const match = devices.find((d) => d.vendorId === saved.vendorId && d.productId === saved.productId && (!saved.serialNumber || d.serialNumber === saved.serialNumber));
    if (match) return match;
  }
  return devices[0] ?? null;
}

/** The first bulk OUT endpoint, preferring the printer-class interface. */
export function findOut(device: USBDevice): { config: number; iface: number; alt: number; endpoint: number } | null {
  const configs = device.configurations.length ? device.configurations : device.configuration ? [device.configuration] : [];
  let fallback: { config: number; iface: number; alt: number; endpoint: number } | null = null;
  for (const c of configs) {
    for (const i of c.interfaces) {
      for (const a of i.alternates) {
        const ep = a.endpoints.find((e) => e.direction === "out" && e.type === "bulk");
        if (!ep) continue;
        const found = { config: c.configurationValue, iface: i.interfaceNumber, alt: a.alternateSetting, endpoint: ep.endpointNumber };
        if (a.interfaceClass === 7) return found;
        fallback ??= found;
      }
    }
  }
  return fallback;
}

/** Why the last print job failed (any printer type), for a helpful message. */
export type UsbProblem = "noPrinter" | "busy" | "noAnswer" | "unreachable" | "coverOpen" | "paperOut" | "notAndroid";
let lastProblem: UsbProblem = "noAnswer";
export const usbProblem = () => lastProblem;
export const setPrinterProblem = (p: UsbProblem) => {
  lastProblem = p;
};
export const markNoPrinter = () => setPrinterProblem("noPrinter");

export function classifyUsbError(e: unknown): UsbProblem {
  const err = e as { name?: string; message?: string } | null;
  const msg = `${err?.name ?? ""} ${err?.message ?? ""}`.toLowerCase();
  if (msg.includes("noprinter") || err?.name === "NotFoundError") return "noPrinter";
  // Another tab (or another app on the tablet) is holding the printer.
  if (msg.includes("claim") || err?.name === "SecurityError" || msg.includes("access denied") || msg.includes("busy")) return "busy";
  return "noAnswer";
}

async function release(device: USBDevice, iface: number) {
  try {
    if (device.opened) await device.releaseInterface(iface);
  } catch {}
  try {
    if (device.opened) await device.close();
  } catch {}
}

/** One job: open, claim, send, then let go so other tabs and later jobs can use the printer. */
async function sendOnce(device: USBDevice, bytes: Uint8Array, chunk: number): Promise<void> {
  const out = findOut(device);
  if (!out) throw new Error("noEndpoint");
  try {
    if (!device.opened) await device.open();
    if (!device.configuration || device.configuration.configurationValue !== out.config) await device.selectConfiguration(out.config);
    const iface = device.configuration!.interfaces.find((i) => i.interfaceNumber === out.iface);
    if (!iface?.claimed) await device.claimInterface(out.iface);
    if (out.alt) await device.selectAlternateInterface(out.iface, out.alt);
    for (let i = 0; i < bytes.length; i += chunk) {
      const r = await device.transferOut(out.endpoint, bytes.slice(i, i + chunk));
      if (r.status !== "ok") throw new Error("transfer");
    }
  } finally {
    await release(device, out.iface);
  }
}

// Jobs go to the printer one at a time (e.g. "open drawer" and the receipt
// right after a cash payment), never at the same moment.
let queue: Promise<unknown> = Promise.resolve();

export function sendToPrinter(device: USBDevice, bytes: Uint8Array, chunk = 4096): Promise<void> {
  const job = queue.then(async () => {
    try {
      await sendOnce(device, bytes, chunk);
    } catch (first) {
      // A tablet that slept or a re-plugged cable leaves a stale connection: try once more, fresh.
      await new Promise((r) => setTimeout(r, 400));
      try {
        await sendOnce(device, bytes, chunk);
      } catch {
        lastProblem = classifyUsbError(first);
        throw first;
      }
    }
  });
  queue = job.catch(() => {});
  return job;
}
