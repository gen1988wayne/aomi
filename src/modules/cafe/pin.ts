/** Café module (shared): staff PIN checks for the café tablet lock screen. */
import { createHash, timingSafeEqual } from "node:crypto";

/** Same digest as the database's pin_digest(salt, pin). */
export function pinDigest(salt: string, pin: string): string {
  return createHash("sha256").update(`${salt}:${pin}`, "utf8").digest("hex");
}

export function pinMatches(salt: string | null, hash: string | null, pin: string): boolean {
  if (!salt || !hash || !/^[0-9]{4,6}$/.test(pin)) return false;
  const a = Buffer.from(pinDigest(salt, pin));
  const b = Buffer.from(hash);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Wrong PINs allowed per staff member in LOCK_MINUTES before the lock screen refuses them. */
export const MAX_WRONG = 5;
export const LOCK_MINUTES = 10;

/** Staff with no email login get a hidden one at this domain (they only ever sign in with a PIN). */
export const PIN_LOGIN_DOMAIN = "staff.aomi.invalid";
export const isPinOnlyEmail = (email: string | null | undefined) => !!email && email.toLowerCase().endsWith(`@${PIN_LOGIN_DOMAIN}`);
