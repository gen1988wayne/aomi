/** Tables & QR module (shared): table labels and customer links. */

export type DiningTable = { id: string; label: string; sort: number; qrToken: string };

/** Customer order link for a table. */
export function tableLink(origin: string, qrToken: string): string {
  return `${origin.replace(/\/$/, "")}/t/${encodeURIComponent(qrToken)}`;
}

/** Next label when adding a table: one more than the highest numeric label. */
export function nextTableLabel(labels: readonly string[]): string {
  const nums = labels.filter((l) => /^\d+$/.test(l)).map(Number);
  let n = (nums.length ? Math.max(...nums) : 0) + 1;
  while (labels.includes(String(n))) n++;
  return String(n);
}

export const TABLE_LABEL_MAX = 20;

export function cleanTableLabel(raw: string): string | null {
  const v = raw.trim().replace(/\s+/g, " ");
  return v.length >= 1 && v.length <= TABLE_LABEL_MAX ? v : null;
}
