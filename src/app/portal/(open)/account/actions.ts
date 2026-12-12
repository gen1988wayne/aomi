"use server";
import { createClient } from "@/lib/supabase/server";
import { readPortalSession } from "@/modules/accounts/portal";
import { allowRate } from "@/modules/security/rate-limit";
import { getCurrentUser } from "@/modules/tenancy/data";

export type AccountResult = { ok: true } | { ok: false; error: "notAllowed" | "wrongPassword" | "weakPassword" | "failed" };

/** Change the business login password (owner in the portal; the current password is needed). */
export async function changePassword(current: string, next: string): Promise<AccountResult> {
  const user = await getCurrentUser();
  const supabase = await createClient();
  if (!user?.email || !supabase) return { ok: false, error: "notAllowed" };
  if ((await readPortalSession(user.id))?.role !== "owner") return { ok: false, error: "notAllowed" };
  if (next.length < 8 || next.length > 200) return { ok: false, error: "weakPassword" };
  if (!(await allowRate("ownerLoginEmail", user.email))) return { ok: false, error: "notAllowed" };
  const { error: bad } = await supabase.auth.signInWithPassword({ email: user.email, password: current });
  if (bad) return { ok: false, error: "wrongPassword" };
  const { error } = await supabase.auth.updateUser({ password: next });
  return error ? { ok: false, error: error.code === "weak_password" || error.code === "same_password" ? "weakPassword" : "failed" } : { ok: true };
}
