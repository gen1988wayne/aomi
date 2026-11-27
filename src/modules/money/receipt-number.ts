/**
 * Receipt numbers: `YYMMDD-NNN` in the outlet's local time zone, counting from
 * 001 each day (e.g. 261126-001). Past 999 the counter keeps growing (1000+).
 */

export function localDateParts(at: Date, timeZone: string): { yy: string; mm: string; dd: string } {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "2-digit",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { yy: get("year"), mm: get("month"), dd: get("day") };
}

export function formatReceiptNo(at: Date, sequence: number, timeZone = "Asia/Kuala_Lumpur"): string {
  if (!Number.isInteger(sequence) || sequence < 1) {
    throw new RangeError(`Receipt sequence must start at 1, got ${sequence}`);
  }
  const { yy, mm, dd } = localDateParts(at, timeZone);
  return `${yy}${mm}${dd}-${String(sequence).padStart(3, "0")}`;
}

const RECEIPT_RE = /^(\d{2})(\d{2})(\d{2})-(\d{3,})$/;

export function parseReceiptNo(no: string): { yymmdd: string; sequence: number } | null {
  const m = RECEIPT_RE.exec(no);
  if (!m) return null;
  return { yymmdd: m[1] + m[2] + m[3], sequence: Number(m[4]) };
}
