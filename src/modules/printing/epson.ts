/**
 * Epson TM printers on the shop network (LAN / Wi-Fi) via ePOS-Print: the
 * printer runs a small web service that takes an XML print job. Models:
 * TM-m30II/III, TM-T82X/X-II/IV, TM-T20III/IV, TM-T88VI/VII and others with
 * "ePOS-Print" enabled.
 *
 * AOMI is served over https, so the printer is reached over https too; the
 * tablet must trust the printer's own certificate once (open https://IP and
 * choose "Proceed").
 */
import type { PrintJob } from "./escpos";
import { toBase64 } from "./bytes";

/** IPv4 address or a local host name, as typed by the owner. */
export function cleanPrinterAddress(input: string): string | null {
  const v = input.trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
  if (/^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}(:\d{1,5})?$/.test(v)) return v;
  // Numbers and dots only but not a valid IP (e.g. 192.168.1.300): a typo, not a name.
  if (/^[\d.:]+$/.test(v)) return null;
  if (/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9-]{1,63})*(:\d{1,5})?$/i.test(v)) return v.toLowerCase();
  return null;
}

export const eposUrl = (address: string) => `https://${address}/cgi-bin/epos/service.cgi?devid=local_printer&timeout=10000`;
/** Page the owner opens once to trust the printer's certificate. */
export const trustUrl = (address: string) => `https://${address}/`;

/** The ePOS-Print request: raster image (same 1-bit data as USB), feed + cut, drawer pulse. */
export function eposXml(job: PrintJob): string {
  const parts: string[] = [];
  if (job.image) {
    const { bits, bytesPerRow, height } = job.image;
    parts.push(`<image width="${bytesPerRow * 8}" height="${height}" color="color_1" mode="mono">${toBase64(bits)}</image>`);
  }
  if (job.cut ?? !!job.image) parts.push(`<cut type="feed"/>`);
  if (job.drawer) parts.push(`<pulse drawer="drawer_1" time="pulse_100"/>`);
  return (
    `<?xml version="1.0" encoding="utf-8"?>` +
    `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body>` +
    `<epos-print xmlns="http://www.epson-pos.com/schemas/2011/03/epos-print">${parts.join("")}</epos-print>` +
    `</s:Body></s:Envelope>`
  );
}

/** Reads the printer's reply: ok, or the printer's own error code (e.g. EPTR_COVER_OPEN). */
export function eposResult(responseXml: string): { ok: true } | { ok: false; code: string } {
  if (/success\s*=\s*"true"/.test(responseXml)) return { ok: true };
  return { ok: false, code: /code\s*=\s*"([^"]*)"/.exec(responseXml)?.[1] || "unknown" };
}

export async function sendEpson(address: string, job: PrintJob, timeoutMs = 15000): Promise<void> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(eposUrl(address), {
      method: "POST",
      headers: { "Content-Type": "text/xml; charset=utf-8", "If-Modified-Since": "Thu, 01 Jan 1970 00:00:00 GMT", SOAPAction: '""' },
      body: eposXml(job),
      signal: ctrl.signal,
    });
    const res = eposResult(await r.text());
    if (!res.ok) throw Object.assign(new Error(`epson:${res.code}`), { name: "PrinterError" });
  } finally {
    clearTimeout(timer);
  }
}
