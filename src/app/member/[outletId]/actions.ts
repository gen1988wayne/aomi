"use server";
import { cookies } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { hashPin, memberCookieName, PIN_LOCK_MINUTES, PIN_MAX_FAILS, readMemberSession, signMemberSession, verifyPin } from "@/modules/members/auth";
import { loadMemberOutlet } from "@/modules/members/data";
import { businessHas } from "@/modules/plans/server";
import { normalizePhone, PIN_RE } from "@/modules/members/phone";

export type MemberResult = { ok: true } | { ok: false; error: "invalid" | "phone" | "pin" | "name" | "phoneTaken" | "wrong" | "locked" | "points" | "off" | "plan" | "failed" };

async function setSession(memberId: string, businessId: string) {
  const s = signMemberSession(memberId, businessId);
  (await cookies()).set(memberCookieName(businessId), s.value, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: s.maxAge });
}

async function outletFor(outletId: string) {
  const o = await loadMemberOutlet(outletId);
  return o && o.features.members ? o : null;
}

export async function joinMember(
  outletId: string,
  input: { name: string; phone: string; birthday: string; pin: string; marketing: boolean },
): Promise<MemberResult> {
  const o = await outletFor(outletId);
  const db = createAdminClient();
  if (!o || !db) return { ok: false, error: "off" };
  const name = String(input?.name ?? "").trim();
  const phone = normalizePhone(String(input?.phone ?? ""));
  const pin = String(input?.pin ?? "");
  const birthday = /^\d{4}-\d{2}-\d{2}$/.test(input?.birthday ?? "") ? input.birthday : null;
  if (!name || name.length > 60) return { ok: false, error: "name" };
  if (!phone) return { ok: false, error: "phone" };
  if (!PIN_RE.test(pin)) return { ok: false, error: "pin" };
  const { data, error } = await db.rpc("member_join", {
    p_business: o.businessId,
    p_outlet: o.outletId,
    p_phone: phone,
    p_name: name,
    p_birthday: birthday,
    p_pin_hash: hashPin(pin),
    p_marketing: !!input.marketing,
  });
  if (error) return { ok: false, error: error.hint === "phoneTaken" ? "phoneTaken" : "failed" };
  await setSession(data as string, o.businessId);
  return { ok: true };
}

export async function loginMember(outletId: string, phoneInput: string, pin: string): Promise<MemberResult> {
  const o = await outletFor(outletId);
  const db = createAdminClient();
  if (!o || !db) return { ok: false, error: "off" };
  const phone = normalizePhone(String(phoneInput ?? ""));
  if (!phone || !PIN_RE.test(String(pin ?? ""))) return { ok: false, error: "wrong" };
  const { data: m } = await db.from("members").select("id, pin_hash").eq("business_id", o.businessId).eq("phone", phone).maybeSingle();
  if (!m) return { ok: false, error: "wrong" };
  // Count the attempt first, atomically: parallel guesses can't skip the lockout.
  const { data: allowed, error: attemptError } = await db.rpc("member_pin_attempt", { p_member: m.id, p_max: PIN_MAX_FAILS, p_lock_minutes: PIN_LOCK_MINUTES });
  if (attemptError) return { ok: false, error: "failed" };
  if (!allowed) return { ok: false, error: "locked" };
  if (!verifyPin(pin, m.pin_hash)) {
    const { data: after } = await db.from("members").select("pin_locked_until").eq("id", m.id).single();
    return { ok: false, error: after?.pin_locked_until ? "locked" : "wrong" };
  }
  await db.from("members").update({ pin_fails: 0, pin_locked_until: null }).eq("id", m.id);
  await setSession(m.id, o.businessId);
  return { ok: true };
}

export async function logoutMember(outletId: string): Promise<MemberResult> {
  const o = await loadMemberOutlet(outletId);
  if (o) (await cookies()).delete(memberCookieName(o.businessId));
  return { ok: true };
}

/** Swap points for a voucher (signed-in member). */
export async function redeemPoints(outletId: string, voucherId: string): Promise<MemberResult> {
  const o = await outletFor(outletId);
  const db = createAdminClient();
  if (!o || !db) return { ok: false, error: "off" };
  const memberId = readMemberSession((await cookies()).get(memberCookieName(o.businessId))?.value, o.businessId);
  if (!memberId || !/^[0-9a-f-]{36}$/i.test(voucherId)) return { ok: false, error: "invalid" };
  if (!(await businessHas(o.businessId, "crm_vouchers"))) return { ok: false, error: "plan" };
  const { error } = await db.rpc("redeem_points", { p_member: memberId, p_voucher: voucherId });
  if (error) return { ok: false, error: error.hint === "points" ? "points" : "failed" };
  return { ok: true };
}
