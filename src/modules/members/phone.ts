/**
 * Phone numbers are stored in international form (+60123456789). Malaysian
 * numbers can be typed the usual ways: 012-345 6789, 60123456789, +60 12…
 */
export function normalizePhone(input: string, defaultCountry = "60"): string | null {
  const raw = input.trim();
  let digits = raw.replace(/[\s\-().]/g, "");
  if (!/^\+?\d+$/.test(digits)) return null;
  if (digits.startsWith("+")) digits = digits.slice(1);
  else if (digits.startsWith("00")) digits = digits.slice(2);
  else if (digits.startsWith("0")) digits = defaultCountry + digits.slice(1);
  else if (!digits.startsWith(defaultCountry)) digits = defaultCountry + digits;
  if (!/^[1-9]\d{7,14}$/.test(digits)) return null;
  // Malaysian numbers: 60 + 8 to 10 digits.
  if (digits.startsWith("60") && !/^60\d{8,10}$/.test(digits)) return null;
  return `+${digits}`;
}

/** +60123456789 → 012-345 6789 (other countries as stored). */
export function formatPhone(e164: string): string {
  const m = /^\+60(1\d)(\d{3,4})(\d{4})$/.exec(e164);
  return m ? `0${m[1]}-${m[2]} ${m[3]}` : e164;
}

/** Last 4 digits only, for showing on shared screens. */
export const maskPhone = (e164: string) => `•••• ${e164.slice(-4)}`;

export const PIN_RE = /^[0-9]{4,6}$/;
