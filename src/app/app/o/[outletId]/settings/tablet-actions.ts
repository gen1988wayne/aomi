"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { hasPortalSession } from "@/modules/accounts/portal";
import { pairWithToken } from "@/modules/cafe/device";
import { getOutletContext } from "@/modules/tenancy/outlet";

export type TabletResult = { ok: true } | { ok: false; error: "notAllowed" | "invalid" | "failed" | "pinFormat" | "pinTaken" };

/** Tablets and staff PINs: the owner, in the Backend Portal (password login). */
async function ownerGuard(outletId: string) {
  const ctx = await getOutletContext(outletId);
  if (ctx.role !== "owner" || !(await hasPortalSession(ctx.userId))) return null;
  return { ctx, db: (await createClient())! };
}
const done = (outletId: string): TabletResult => {
  revalidatePath(`/portal/o/${outletId}/settings`);
  return { ok: true };
};

export async function addTablet(outletId: string, name: string): Promise<TabletResult> {
  const g = await ownerGuard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  const n = z.string().trim().min(1).max(40).safeParse(name);
  if (!n.success) return { ok: false, error: "invalid" };
  const { count } = await g.db.from("cafe_devices").select("id", { count: "exact", head: true }).eq("outlet_id", outletId);
  if ((count ?? 0) >= 20) return { ok: false, error: "invalid" };
  const { error } = await g.db.from("cafe_devices").insert({ business_id: g.ctx.business.id, outlet_id: outletId, name: n.data });
  return error ? { ok: false, error: "failed" } : done(outletId);
}

/** Remove a tablet: its link stops working and it shows "not a café tablet" at once. */
export async function removeTablet(outletId: string, id: string): Promise<TabletResult> {
  const g = await ownerGuard(outletId);
  if (!g || !z.uuid().safeParse(id).success) return { ok: false, error: "notAllowed" };
  const { data, error } = await g.db.from("cafe_devices").delete().eq("id", id).eq("outlet_id", outletId).select("id");
  return error || !data?.length ? { ok: false, error: "failed" } : done(outletId);
}

/** "Use this device": make the browser the owner is on now that café tablet. */
export async function pairThisBrowser(outletId: string, id: string): Promise<TabletResult> {
  const g = await ownerGuard(outletId);
  if (!g || !z.uuid().safeParse(id).success) return { ok: false, error: "notAllowed" };
  const { data } = await g.db.from("cafe_devices").select("token").eq("id", id).eq("outlet_id", outletId).maybeSingle();
  if (!data || !(await pairWithToken(data.token))) return { ok: false, error: "failed" };
  return { ok: true };
}

/** Set (4–6 digits) or clear (empty) a team member's café PIN. */
export async function setStaffPin(outletId: string, userId: string, pin: string): Promise<TabletResult> {
  const g = await ownerGuard(outletId);
  if (!g || !z.uuid().safeParse(userId).success) return { ok: false, error: "notAllowed" };
  if (pin && !/^[0-9]{4,6}$/.test(pin)) return { ok: false, error: "pinFormat" };
  const { error } = await g.db.rpc("set_staff_pin", { p_business: g.ctx.business.id, p_user: userId, p_pin: pin || null });
  if (error) return { ok: false, error: error.hint === "pinTaken" ? "pinTaken" : error.hint === "pinFormat" ? "pinFormat" : "failed" };
  return done(outletId);
}
