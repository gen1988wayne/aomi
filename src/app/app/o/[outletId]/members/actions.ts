"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { hashPin } from "@/modules/members/auth";
import { PIN_RE } from "@/modules/members/phone";
import { businessHas } from "@/modules/plans/server";
import { getOutletContext } from "@/modules/tenancy/outlet";
import { can } from "@/modules/tenancy/roles";

export type MembersResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: "notAllowed" | "invalid" | "points" | "reason" | "plan" | "failed" };

async function guard(outletId: string) {
  const ctx = await getOutletContext(outletId);
  if (!can(ctx.role, "outlet.settings")) return null;
  return { ctx, db: (await createClient())! };
}

const uuid = z.uuid();

export type MemberDetail = {
  ledger: { id: string; points: number; stamps: number; reason: string; note: string | null; createdAt: string }[];
  vouchers: { id: string; code: string; name: string; expiresAt: string; usedAt: string | null }[];
};

export async function getMemberDetail(outletId: string, memberId: string): Promise<MembersResult<MemberDetail>> {
  const g = await guard(outletId);
  if (!g || !uuid.safeParse(memberId).success) return { ok: false, error: "notAllowed" };
  const [ledger, vouchers] = await Promise.all([
    g.db.from("member_ledger").select("id, points, stamps, reason, note, created_at").eq("member_id", memberId).order("created_at", { ascending: false }).limit(30),
    g.db.from("member_vouchers").select("id, code, expires_at, used_at, vouchers ( name )").eq("member_id", memberId).order("issued_at", { ascending: false }).limit(30),
  ]);
  return {
    ok: true,
    data: {
      ledger: (ledger.data ?? []).map((l) => ({ id: l.id, points: l.points, stamps: l.stamps, reason: l.reason, note: l.note, createdAt: l.created_at })),
      vouchers: (vouchers.data ?? []).map((v) => ({ id: v.id, code: v.code, name: (v.vouchers as unknown as { name: string }).name, expiresAt: v.expires_at, usedAt: v.used_at })),
    },
  };
}

export async function adjustPoints(outletId: string, memberId: string, points: number, note: string): Promise<MembersResult> {
  const g = await guard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  if (!uuid.safeParse(memberId).success || !Number.isInteger(points) || points === 0 || Math.abs(points) > 1_000_000) return { ok: false, error: "invalid" };
  if (!String(note ?? "").trim()) return { ok: false, error: "reason" };
  const { error } = await g.db.rpc("adjust_member_points", { p_member: memberId, p_points: points, p_note: String(note).trim().slice(0, 200) });
  if (error) return { ok: false, error: error.hint === "points" ? "points" : error.hint === "reason" ? "reason" : "failed" };
  revalidatePath(`/app/o/${outletId}/members`);
  return { ok: true };
}

export async function giveVoucher(outletId: string, memberId: string, voucherId: string): Promise<MembersResult> {
  const g = await guard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  if (!uuid.safeParse(memberId).success || !uuid.safeParse(voucherId).success) return { ok: false, error: "invalid" };
  if (!(await businessHas(g.ctx.business.id, "crm_vouchers"))) return { ok: false, error: "plan" };
  const { error } = await g.db.rpc("give_member_voucher", { p_member: memberId, p_voucher: voucherId });
  return error ? { ok: false, error: "failed" } : { ok: true };
}

/** The customer forgot their PIN: they type a new one on the staff tablet. */
export async function resetMemberPin(outletId: string, memberId: string, pin: string): Promise<MembersResult> {
  const g = await guard(outletId);
  const admin = createAdminClient();
  if (!g || !admin) return { ok: false, error: "notAllowed" };
  if (!uuid.safeParse(memberId).success || !PIN_RE.test(String(pin ?? ""))) return { ok: false, error: "invalid" };
  const { data, error } = await admin
    .from("members")
    .update({ pin_hash: hashPin(pin), pin_fails: 0, pin_locked_until: null })
    .eq("id", memberId)
    .eq("business_id", g.ctx.business.id)
    .select("id");
  return error || !data?.length ? { ok: false, error: "failed" } : { ok: true };
}

// ------------------------------------------------------------------ birthdays

/** WhatsApp tapped: mark the member as greeted this year and give the birthday voucher. */
export async function markBirthdaySent(outletId: string, memberId: string): Promise<MembersResult> {
  const g = await guard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  if (!uuid.safeParse(memberId).success) return { ok: false, error: "invalid" };
  if (!(await businessHas(g.ctx.business.id, "crm_vouchers"))) return { ok: false, error: "plan" };
  const { error } = await g.db.rpc("mark_birthday_sent", { p_member: memberId });
  if (error) return { ok: false, error: error.code === "42501" ? "notAllowed" : "failed" };
  revalidatePath(`/app/o/${outletId}/members`);
  return { ok: true };
}

/** The owner's own birthday greeting ("" = use the standard one). */
export async function saveBirthdayMessage(outletId: string, text: string): Promise<MembersResult> {
  const g = await guard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  const v = z.string().trim().max(500).safeParse(text);
  if (!v.success) return { ok: false, error: "invalid" };
  const { error } = await g.db
    .from("loyalty_settings")
    .upsert({ business_id: g.ctx.business.id, birthday_message: v.data }, { onConflict: "business_id" });
  if (error) return { ok: false, error: "failed" };
  revalidatePath(`/app/o/${outletId}/members`);
  return { ok: true };
}
