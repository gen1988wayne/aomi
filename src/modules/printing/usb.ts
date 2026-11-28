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

export async function sendToPrinter(device: USBDevice, bytes: Uint8Array, chunk = 4096): Promise<void> {
  const out = findOut(device);
  if (!out) throw new Error("noEndpoint");
  if (!device.opened) await device.open();
  if (!device.configuration || device.configuration.configurationValue !== out.config) await device.selectConfiguration(out.config);
  const iface = device.configuration!.interfaces.find((i) => i.interfaceNumber === out.iface);
  if (!iface?.claimed) await device.claimInterface(out.iface);
  if (out.alt) await device.selectAlternateInterface(out.iface, out.alt);
  for (let i = 0; i < bytes.length; i += chunk) {
    const r = await device.transferOut(out.endpoint, bytes.slice(i, i + chunk));
    if (r.status !== "ok") throw new Error("transfer");
  }
}
