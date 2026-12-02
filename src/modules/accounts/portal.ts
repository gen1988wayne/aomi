import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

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

function secret(): string {
  const s = process.env.MEMBER_SESSION_SECRET || process.env.SUPABASE_SECRET_KEY;
  if (!s) throw new Error("No server secret");
  return s;
}
const sign = (body: string) => createHmac("sha256", secret()).update(`aomi-portal-v2:${body}`).digest("base64url");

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
  const want = Buffer.from(sign(body));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString()) as Payload;
    if (p.u !== loginUserId || p.exp < Date.now() || (p.role !== "owner" && p.role !== "manager")) return null;
    return { businessId: p.businessId, memberId: p.memberId, role: p.role, name: p.name };
  } catch {
    return null;
  }
}
