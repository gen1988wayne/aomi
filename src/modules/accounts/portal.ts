import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { signingKey, verifyingKeys } from "@/modules/security/secrets";

/**
 * Backend Portal session: opened with a personal ID + PIN (the owner, or a
 * manager) on a browser that is logged in with the business email. Signed,
 * tied to that login and business, and ends after PORTAL_HOURS (or "Lock").
 */
const COOKIE = "aomi_portal";
export const PORTAL_HOURS = 12;

export type PortalRole = "owner" | "manager";
export type PortalSession = { businessId: string; memberId: string; role: PortalRole; name: string };
type Payload = PortalSession & { u: string; exp: number };

// Signed with the app secret (AOMI_SESSION_SECRET), never the Supabase key.
const signWith = (key: string, body: string) => createHmac("sha256", key).update(`aomi-portal-v2:${body}`).digest("base64url");
const sign = (body: string) => signWith(signingKey("portal-session-v1"), body);

export async function startPortalSession(loginUserId: string, s: PortalSession) {
  const body = Buffer.from(JSON.stringify({ ...s, u: loginUserId, exp: Date.now() + PORTAL_HOURS * 3600_000 } satisfies Payload)).toString("base64url");
  (await cookies()).set(COOKIE, `${body}.${sign(body)}`, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: PORTAL_HOURS * 3600 });
}

export async function endPortalSession() {
  (await cookies()).delete(COOKIE);
}

/** The portal session of this browser for this login (null when locked, expired or someone else's). */
export async function readPortalSession(loginUserId: string): Promise<PortalSession | null> {
  const v = (await cookies()).get(COOKIE)?.value ?? "";
  const [body, sig] = v.split(".");
  if (!body || !sig) return null;
  let keys: string[];
  try {
    keys = verifyingKeys("portal-session-v1");
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    return null;
  }
  const got = Buffer.from(sig);
  const ok = keys.some((key) => {
    const want = Buffer.from(signWith(key, body));
    return want.length === got.length && timingSafeEqual(want, got);
  });
  if (!ok) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString()) as Payload;
    if (p.u !== loginUserId || p.exp < Date.now() || (p.role !== "owner" && p.role !== "manager")) return null;
    return { businessId: p.businessId, memberId: p.memberId, role: p.role, name: p.name };
  } catch {
    return null;
  }
}
