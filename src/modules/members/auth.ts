import "server-only";
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { signingKey, verifyingKeys } from "@/modules/security/secrets";

const SEP = "$";

/** PINs: salted scrypt, stored as "scrypt", salt and hash (hex) joined by "$". */
export function hashPin(pin: string): string {
  const salt = randomBytes(16).toString("hex");
  return ["scrypt", salt, scryptSync(pin, salt, 32).toString("hex")].join(SEP);
}

export function verifyPin(pin: string, stored: string): boolean {
  const [kind, salt, hash] = stored.split(SEP);
  if (kind !== "scrypt" || !salt || !hash) return false;
  const a = Buffer.from(hash, "hex");
  const b = scryptSync(pin, salt, a.length);
  return a.length > 0 && a.length === b.length && timingSafeEqual(a, b);
}

export const PIN_MAX_FAILS = 5;
export const PIN_LOCK_MINUTES = 15;

// Member sign-in: a signed cookie per business (no PIN inside it).
const SESSION_DAYS = 180;
export const memberCookieName = (businessId: string) => `aomi_m_${businessId.replace(/-/g, "").slice(0, 16)}`;


export function signMemberSession(memberId: string, businessId: string, now = Date.now()): { value: string; maxAge: number } {
  const exp = Math.floor(now / 1000) + SESSION_DAYS * 86400;
  const body = `${memberId}.${businessId}.${exp}`;
  const sig = createHmac("sha256", signingKey("member-session-v1")).update(body).digest("base64url");
  return { value: `${body}.${sig}`, maxAge: SESSION_DAYS * 86400 };
}

/** The member id, if the cookie is genuine, unexpired and for this business. */
export function readMemberSession(value: string | undefined, businessId: string, now = Date.now()): string | null {
  if (!value) return null;
  const parts = value.split(".");
  if (parts.length !== 4) return null;
  const [memberId, biz, exp, sig] = parts;
  if (biz !== businessId || Number(exp) * 1000 < now) return null;
  if (!/^[0-9a-f-]{36}$/i.test(memberId)) return null;
  const got = Buffer.from(sig);
  // Current key first; the previous one keeps older cookies valid after a key change.
  let keys: string[];
  try {
    keys = verifyingKeys("member-session-v1");
  } catch (e) {
    // Missing secret on the server: treat as signed out instead of breaking the page.
    console.error(e instanceof Error ? e.message : e);
    return null;
  }
  const ok = keys.some((key) => {
    const want = Buffer.from(createHmac("sha256", key).update(`${memberId}.${biz}.${exp}`).digest("base64url"));
    return got.length === want.length && timingSafeEqual(got, want);
  });
  return ok ? memberId : null;
}
