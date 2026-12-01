"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { endPortalSession } from "@/modules/accounts/portal";
import { currentDevice } from "@/modules/cafe/device";
import { LOCK_MINUTES, MAX_WRONG, pinMatches } from "@/modules/cafe/pin";

export type PinResult = { ok: false; error: "notPaired" | "wrong" | "locked" | "failed"; left?: number };

/**
 * Lock screen: sign this café tablet in as the tapped staff member if the PIN
 * is theirs. Wrong PINs are counted per staff member (5 per 10 minutes).
 * The session made here never opens the Backend Portal.
 */
export async function pinSignIn(userId: string, pin: string): Promise<PinResult> {
  const device = await currentDevice();
  const admin = createAdminClient();
  const supabase = await createClient();
  if (!device || !admin || !supabase) return { ok: false, error: "notPaired" };
  if (!z.uuid().safeParse(userId).success) return { ok: false, error: "failed" };
  const { data: m } = await admin
    .from("business_members")
    .select("user_id, role, outlet_ids, pin_salt, pin_hash")
    .eq("business_id", device.businessId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!m || !m.pin_hash || (m.outlet_ids && !m.outlet_ids.includes(device.outletId))) return { ok: false, error: "failed" };
  const since = new Date(Date.now() - LOCK_MINUTES * 60_000).toISOString();
  const { count } = await admin.from("pin_attempts").select("id", { count: "exact", head: true }).eq("business_id", device.businessId).eq("user_id", userId).eq("ok", false).gte("at", since);
  if ((count ?? 0) >= MAX_WRONG) return { ok: false, error: "locked" };
  const good = pinMatches(m.pin_salt, m.pin_hash, pin);
  await admin.from("pin_attempts").insert({ business_id: device.businessId, user_id: userId, ok: good });
  if (!good) {
    const left = MAX_WRONG - (count ?? 0) - 1;
    return left > 0 ? { ok: false, error: "wrong", left } : { ok: false, error: "locked" };
  }
  // Sign in as them: a one-time sign-in link made and used on the server.
  const { data: u } = await admin.auth.admin.getUserById(userId);
  if (!u.user?.email) return { ok: false, error: "failed" };
  const { data: link, error } = await admin.auth.admin.generateLink({ type: "magiclink", email: u.user.email });
  if (error || !link.properties?.hashed_token) return { ok: false, error: "failed" };
  await supabase.auth.signOut({ scope: "local" });
  const { error: vErr } = await supabase.auth.verifyOtp({ type: "magiclink", token_hash: link.properties.hashed_token });
  if (vErr) return { ok: false, error: "failed" };
  await endPortalSession();
  await admin.from("cafe_devices").update({ last_seen_at: new Date().toISOString() }).eq("id", device.id);
  redirect(`/app/o/${device.outletId}/${m.role === "kitchen" ? "kitchen" : "cashier"}`);
}

/** "Switch staff": sign out and show the lock screen again (the tablet stays paired). */
export async function lockCafe() {
  const supabase = await createClient();
  await supabase?.auth.signOut({ scope: "local" });
  await endPortalSession();
  redirect("/cafe");
}
