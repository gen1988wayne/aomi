/**
 * Accounts module (shared): phone numbers as login names.
 * Malaysia first: "012-345 6789" and "60123456789" both become "+60123456789".
 * Other countries need the "+" and country code.
 */
export function normalizePhone(input: string): string | null {
  const raw = String(input ?? "").trim();
  if (!raw || /[^0-9+\s().-]/.test(raw)) return null;
  const plus = raw.startsWith("+");
  let d = raw.replace(/[^0-9]/g, "");
  if (!plus) {
    if (d.startsWith("0")) d = "60" + d.slice(1);
    else if (!d.startsWith("60")) d = "60" + d;
  }
  // Malaysian mobiles/landlines: +60 then 8–10 digits.
  if (d.startsWith("60") && !/^60[1-9][0-9]{7,9}$/.test(d)) return null;
  return /^[1-9][0-9]{7,14}$/.test(d) ? `+${d}` : null;
}

/** "+60123456789" → "+60 12-345 6789" (others: "+" and digits as stored). */
export function formatPhone(e164: string | null | undefined): string {
  if (!e164) return "";
  const m = /^\+60(1[0-9])([0-9]{3,4})([0-9]{4})$/.exec(e164);
  return m ? `+60 ${m[1]}-${m[2]} ${m[3]}` : e164;
}

/** Owners who sign up with only a phone get a hidden login email at this domain. */
export const PHONE_LOGIN_DOMAIN = "owner.aomi.invalid";
export function isPhoneOnlyEmail(email: string | null | undefined): boolean {
  return !!email && email.toLowerCase().endsWith(`@${PHONE_LOGIN_DOMAIN}`);
}
