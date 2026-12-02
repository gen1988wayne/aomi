"use client";
import { useCallback, useEffect, useState } from "react";
import { useLocalStore } from "@/lib/local-store";
import { mediaUrl } from "@/modules/media/media";
import type { CurrencyCode } from "@/modules/money";
import { buildJob, type PaperWidth, type PrintJob } from "./escpos";
import { sendEpson } from "./epson";
import { sendRawbt } from "./rawbt";
import { receiptLines, type Line, type ReceiptDocLike, type ReceiptInfoLike, type ReceiptLabels } from "./layout";
import { renderReceipt } from "./render";
import { choosePrinter, markNoPrinter, printerLinked, reconnectPrinter, rememberedPrinter, sendToPrinter, setPrinterProblem, usbProblem, usbSupported } from "./usb";

/** Printer settings belong to this device (each tablet has its own printer). */
export type PrinterSettings = {
  /** dialog = browser print dialog; usb = cable (Android Chrome); epson = Epson on the network; rawbt = bridge app (Android). */
  mode: "dialog" | "usb" | "epson" | "rawbt";
  /** Network printer's IP address or name (epson). */
  address?: string | null;
  paper: PaperWidth;
  drawerOnCash: boolean;
  device: { vendorId: number; productId: number; serialNumber: string | null; name: string } | null;
};

const DEFAULTS: PrinterSettings = { mode: "dialog", paper: 80, drawerOnCash: true, device: null };

/** Short name of the printer this tablet uses, for "Prints on …". */
export function printerName(s: PrinterSettings): string {
  if (s.mode === "epson") return `Epson · ${s.address ?? ""}`;
  if (s.mode === "rawbt") return "RawBT";
  return s.device?.name ?? "USB";
}

export type PrintOutcome = "usb" | "dialog" | "usbFailed";

/** `storageKey` lets a device keep a separate printer, e.g. a kitchen screen. */
export function usePrinter(storageKey = "aomi:printer") {
  const [settings, setSettings] = useLocalStore<PrinterSettings>(storageKey, DEFAULTS);

  const device = useCallback(async () => (settings.mode === "usb" ? rememberedPrinter(settings.device) : null), [settings.mode, settings.device]);

  const connect = useCallback(
    async (showAll = false) => {
      const d = await choosePrinter(showAll);
      setSettings((s) => ({
        ...s,
        mode: "usb",
        address: null,
        device: { vendorId: d.vendorId, productId: d.productId, serialNumber: d.serialNumber ?? null, name: [d.manufacturerName, d.productName].filter(Boolean).join(" ") || "USB printer" },
      }));
      return d;
    },
    [setSettings],
  );

  const forget = useCallback(async () => {
    const d = await device();
    await d?.forget?.().catch(() => {});
    setSettings((s) => ({ ...s, mode: "dialog", device: null, address: null }));
  }, [device, setSettings]);

  /** Send one job to whichever printer this tablet uses. Throws if it didn't print. */
  const send = useCallback(
    async (job: PrintJob) => {
      if (settings.mode === "epson") {
        if (!settings.address) {
          setPrinterProblem("noPrinter");
          throw new Error("noPrinter");
        }
        try {
          await sendEpson(settings.address, job);
        } catch (e) {
          const msg = String((e as Error).message);
          setPrinterProblem(msg.includes("COVER_OPEN") ? "coverOpen" : msg.includes("EMPTY") ? "paperOut" : msg.startsWith("epson:") ? "noAnswer" : "unreachable");
          throw e;
        }
        return;
      }
      if (settings.mode === "rawbt") {
        try {
          sendRawbt(buildJob(job));
        } catch (e) {
          setPrinterProblem("notAndroid");
          throw e;
        }
        return;
      }
      const d = await device();
      if (!d) {
        // This tablet no longer has Chrome's permission for the printer (or it isn't plugged in).
        markNoPrinter();
        throw new Error("noPrinter");
      }
      await sendToPrinter(d, buildJob(job));
    },
    [device, settings.mode, settings.address],
  );

  /** Print a receipt or bill. USB when set up, otherwise (or on failure) the print dialog. */
  const printReceipt = useCallback(
    async (doc: ReceiptDocLike, info: ReceiptInfoLike, currency: CurrencyCode, labels: ReceiptLabels, date: string, dialog: () => void): Promise<PrintOutcome> => {
      if (settings.mode === "dialog") {
        dialog();
        return "dialog";
      }
      try {
        const image = await renderReceipt(receiptLines(doc, info, currency, labels, date), settings.paper, mediaUrl(info.logoPath));
        await send({ image });
        return "usb";
      } catch {
        dialog();
        return "usbFailed";
      }
    },
    [settings.mode, settings.paper, send],
  );

  /** Print arbitrary lines (kitchen ticket) on the USB printer. Returns false without one. */
  const printLines = useCallback(
    async (lines: Line[]) => {
      if (settings.mode === "dialog") return false;
      try {
        await send({ image: await renderReceipt(lines, settings.paper, null) });
        return true;
      } catch {
        return false;
      }
    },
    [settings.mode, settings.paper, send],
  );

  /** Open the cash drawer (plugged into the printer's RJ11 port). Silent no-op without a USB printer. */
  const openDrawer = useCallback(
    async (force = false) => {
      if (settings.mode === "dialog" || (!force && !settings.drawerOnCash)) return false;
      try {
        await send({ drawer: true });
        return true;
      } catch {
        return false;
      }
    },
    [settings.mode, settings.drawerOnCash, send],
  );

  /** Use a network printer (Epson) or the RawBT bridge app instead of USB. */
  const useNetwork = useCallback(
    (mode: "epson" | "rawbt", address: string | null = null) => setSettings((s) => ({ ...s, mode, address, device: null })),
    [setSettings],
  );

  return { settings, setSettings, connect, forget, link: useUsbLink(settings, setSettings), useNetwork, printReceipt, printLines, openDrawer, send, usbSupported, usbProblem };
}

/**
 * Live "is the USB printer connected?" for the cashier and kitchen screens,
 * re-checked when the tablet wakes, the cable is plugged in or pulled out.
 * `reconnect` is the one-tap fix (must be called from a tap).
 */
function useUsbLink(settings: PrinterSettings, setSettings: (f: (s: PrinterSettings) => PrinterSettings) => void) {
  const [linked, setLinked] = useState<boolean | null>(null);
  const saved = settings.mode === "usb" ? settings.device : null;
  const key = saved ? `${saved.vendorId}:${saved.productId}:${saved.serialNumber ?? ""}` : "";
  useEffect(() => {
    if (!key || !usbSupported()) return;
    const [vendorId, productId, serial] = key.split(":");
    const want = { vendorId: Number(vendorId), productId: Number(productId), serialNumber: serial || null };
    let alive = true;
    const check = () => void printerLinked(want).then((ok) => alive && setLinked(ok)).catch(() => {});
    check();
    const onVisible = () => document.visibilityState === "visible" && check();
    navigator.usb.addEventListener("connect", check);
    navigator.usb.addEventListener("disconnect", check);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", check);
    return () => {
      alive = false;
      navigator.usb.removeEventListener("connect", check);
      navigator.usb.removeEventListener("disconnect", check);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", check);
    };
  }, [key]);

  const reconnect = useCallback(async () => {
    const d = await reconnectPrinter(saved);
    setSettings((s) => ({
      ...s,
      mode: "usb",
      device: { vendorId: d.vendorId, productId: d.productId, serialNumber: d.serialNumber ?? null, name: s.device?.name ?? ([d.manufacturerName, d.productName].filter(Boolean).join(" ") || "USB printer") },
    }));
    setLinked(true);
  }, [saved, setSettings]);

  /** true = ready, false = needs "Connect printer", null = not a USB printer (or not checked yet). */
  return { linked: key ? linked : null, reconnect };
}
