"use client";
import { useCallback } from "react";
import { useLocalStore } from "@/lib/local-store";
import { mediaUrl } from "@/modules/media/media";
import type { CurrencyCode } from "@/modules/money";
import { buildJob, type PaperWidth } from "./escpos";
import { receiptLines, type Line, type ReceiptDocLike, type ReceiptInfoLike, type ReceiptLabels } from "./layout";
import { renderReceipt } from "./render";
import { choosePrinter, markNoPrinter, rememberedPrinter, sendToPrinter, usbProblem, usbSupported } from "./usb";

/** Printer settings belong to this device (each tablet has its own printer). */
export type PrinterSettings = {
  mode: "dialog" | "usb";
  paper: PaperWidth;
  drawerOnCash: boolean;
  device: { vendorId: number; productId: number; serialNumber: string | null; name: string } | null;
};

const DEFAULTS: PrinterSettings = { mode: "dialog", paper: 80, drawerOnCash: true, device: null };

export type PrintOutcome = "usb" | "dialog" | "usbFailed";

export function usePrinter() {
  const [settings, setSettings] = useLocalStore<PrinterSettings>("aomi:printer", DEFAULTS);

  const device = useCallback(async () => (settings.mode === "usb" ? rememberedPrinter(settings.device) : null), [settings.mode, settings.device]);

  const connect = useCallback(
    async (showAll = false) => {
      const d = await choosePrinter(showAll);
      setSettings((s) => ({
        ...s,
        mode: "usb",
        device: { vendorId: d.vendorId, productId: d.productId, serialNumber: d.serialNumber ?? null, name: [d.manufacturerName, d.productName].filter(Boolean).join(" ") || "USB printer" },
      }));
      return d;
    },
    [setSettings],
  );

  const forget = useCallback(async () => {
    const d = await device();
    await d?.forget?.().catch(() => {});
    setSettings((s) => ({ ...s, mode: "dialog", device: null }));
  }, [device, setSettings]);

  const send = useCallback(
    async (bytes: Uint8Array) => {
      const d = await device();
      if (!d) {
        // This tablet no longer has Chrome's permission for the printer (or it isn't plugged in).
        markNoPrinter();
        throw new Error("noPrinter");
      }
      await sendToPrinter(d, bytes);
    },
    [device],
  );

  /** Print a receipt or bill. USB when set up, otherwise (or on failure) the print dialog. */
  const printReceipt = useCallback(
    async (doc: ReceiptDocLike, info: ReceiptInfoLike, currency: CurrencyCode, labels: ReceiptLabels, date: string, dialog: () => void): Promise<PrintOutcome> => {
      if (settings.mode !== "usb") {
        dialog();
        return "dialog";
      }
      try {
        const image = await renderReceipt(receiptLines(doc, info, currency, labels, date), settings.paper, mediaUrl(info.logoPath));
        await send(buildJob({ image }));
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
      if (settings.mode !== "usb") return false;
      try {
        await send(buildJob({ image: await renderReceipt(lines, settings.paper, null) }));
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
      if (settings.mode !== "usb" || (!force && !settings.drawerOnCash)) return false;
      try {
        await send(buildJob({ drawer: true }));
        return true;
      } catch {
        return false;
      }
    },
    [settings.mode, settings.drawerOnCash, send],
  );

  return { settings, setSettings, connect, forget, printReceipt, printLines, openDrawer, send, usbSupported, usbProblem };
}
