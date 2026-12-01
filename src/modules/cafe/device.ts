import "server-only";
import { cookies } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";

/** A paired café tablet keeps its pairing secret in this cookie (~400 days). */
export const DEVICE_COOKIE = "aomi_cafe";
const MAX_AGE = 60 * 60 * 24 * 400;
const TOKEN_RE = /^[0-9a-f]{64}$/;

export type CafeDevice = { id: string; businessId: string; outletId: string; name: string };

async function byToken(token: string | undefined): Promise<CafeDevice | null> {
  if (!token || !TOKEN_RE.test(token)) return null;
  const admin = createAdminClient();
  if (!admin) return null;
  const { data } = await admin.from("cafe_devices").select("id, business_id, outlet_id, name").eq("token", token).maybeSingle();
  return data ? { id: data.id, businessId: data.business_id, outletId: data.outlet_id, name: data.name } : null;
}

/** The tablet this browser is paired as (null when not paired, or the owner removed it). */
export async function currentDevice(): Promise<CafeDevice | null> {
  return byToken((await cookies()).get(DEVICE_COOKIE)?.value);
}

/** True when this browser holds a café-tablet cookie (cheap check, no lookup). */
export async function isPairedBrowser(): Promise<boolean> {
  return TOKEN_RE.test((await cookies()).get(DEVICE_COOKIE)?.value ?? "");
}

/** Pair this browser: remember the secret if it belongs to a tablet. */
export async function pairWithToken(token: string): Promise<CafeDevice | null> {
  const d = await byToken(token);
  if (d) (await cookies()).set(DEVICE_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: MAX_AGE });
  return d;
}

export async function forgetDevice() {
  (await cookies()).delete(DEVICE_COOKIE);
}
