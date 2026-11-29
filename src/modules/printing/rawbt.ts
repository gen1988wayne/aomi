/**
 * Budget printers (Xprinter, Zywell, Aiyin, Caysn, Posmac…) on LAN or
 * Bluetooth, through the free RawBT app on Android. AOMI hands it the same
 * ESC/POS bytes it sends over USB; RawBT forwards them to the printer set up
 * inside the app. Android (Chrome) only.
 */
import { toBase64 } from "./bytes";

export const RAWBT_PLAY_STORE = "https://play.google.com/store/apps/details?id=ru.a402d.rawbtprinter";

export function rawbtUrl(bytes: Uint8Array): string {
  return `intent:base64,${toBase64(bytes)}#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;end;`;
}

export const isAndroid = () => typeof navigator !== "undefined" && /android/i.test(navigator.userAgent);

/** Hands the job to RawBT (the app prints it). There is no reply to wait for. */
export function sendRawbt(bytes: Uint8Array): void {
  if (!isAndroid()) throw Object.assign(new Error("rawbt:notAndroid"), { name: "PrinterError" });
  window.location.href = rawbtUrl(bytes);
}
