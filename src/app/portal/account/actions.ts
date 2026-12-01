"use server";
import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { normalizePhone } from "@/modules/accounts/phone";
import { portalUser } from "@/modules/accounts/portal-access";
import { startPortalSession } from "@/modules/accounts/portal";
import { getCurrentUser } from "@/modules/tenancy/data";

export type AccountResult = { ok: true } | { ok: false; error: "notAllowed" | "nameRequired" | "phoneInvalid" | "phoneTaken" | "wrongPassword" | "weakPassword" | "failed" };

/** Re-check the current password (phone changes and new passwords need it). */
async function passwordOk(password: string): Promise<boolean> {
  const user = await getCurrentUser();
  const supabase = await createClient();
  if (!user?.email || !supabase || !password) return false;
  const { error } = await supabase.auth.signInWithPassword({ email: user.email, password });
  if (!error) await startPortalSession(user.id);
  return !error;
}

export async function saveName(name: string): Promise<AccountResult> {
  const userId = await portalUser();
  if (!userId) return { ok: false, error: "notAllowed" };
  const n = name.trim().slice(0, 60);
  if (!n) return { ok: false, error: "nameRequired" };
  const { error } = await (await createClient())!.from("profiles").update({ display_name: n }).eq("id", userId);
  revalidatePath("/portal", "layout");
  return error ? { ok: false, error: "failed" } : { ok: true };
}

/** Add or change the login phone number (one account per number). */
export async function savePhone(phone: string, password: string): Promise<AccountResult> {
  const userId = await portalUser();
  const admin = createAdminClient();
  if (!userId || !admin) return { ok: false, error: "notAllowed" };
  const p = normalizePhone(phone);
  if (!p) return { ok: false, error: "phoneInvalid" };
  if (!(await passwordOk(password))) return { ok: false, error: "wrongPassword" };
  const taken = (await admin.from("profiles").select("id").eq("phone", p).maybeSingle()).data;
  if (taken && taken.id !== userId) return { ok: false, error: "phoneTaken" };
  const { error } = await admin.from("profiles").update({ phone: p }).eq("id", userId);
  revalidatePath("/portal/account");
  return error ? { ok: false, error: error.code === "23505" ? "phoneTaken" : "failed" } : { ok: true };
}

export async function changePassword(current: string, next: string): Promise<AccountResult> {
  const userId = await portalUser();
  if (!userId) return { ok: false, error: "notAllowed" };
  if (next.length < 8 || next.length > 200) return { ok: false, error: "weakPassword" };
  if (!(await passwordOk(current))) return { ok: false, error: "wrongPassword" };
  const { error } = await (await createClient())!.auth.updateUser({ password: next });
  return error ? { ok: false, error: error.code === "weak_password" || error.code === "same_password" ? "weakPassword" : "failed" } : { ok: true };
}
