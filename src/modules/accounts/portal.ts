import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

/**
 * Backend Portal session: set only when the owner logs in with their password
 * (phone or email). A café tablet signed in with a staff PIN never gets it,
 * so the portal always asks for the owner's password there. Kept ~400 days,
 * like the login itself, so owners stay logged in on their own phone.
 */
const COOKIE = "aomi_portal";
const MAX_AGE = 60 * 60 * 24 * 400;

function secret(): string {
  const s = process.env.MEMBER_SESSION_SECRET || process.env.SUPABASE_SECRET_KEY;
  if (!s) throw new Error("No server secret");
  return s;
}
const sign = (userId: string) => createHmac("sha256", secret()).update(`aomi-portal-v1:${userId}`).digest("base64url");

export async function startPortalSession(userId: string) {
  (await cookies()).set(COOKIE, `${userId}.${sign(userId)}`, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: MAX_AGE });
}

export async function endPortalSession() {
  (await cookies()).delete(COOKIE);
}

/** True when this browser logged in to the portal with a password as this user. */
export async function hasPortalSession(userId: string): Promise<boolean> {
  const v = (await cookies()).get(COOKIE)?.value ?? "";
  const [id, sig] = v.split(".");
  if (id !== userId || !sig) return false;
  const want = Buffer.from(sign(userId));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}
