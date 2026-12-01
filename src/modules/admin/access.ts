import "server-only";
import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/modules/tenancy/data";
import {
  adminCan,
  isAdminRole,
  type AdminAction,
  type AdminRole,
} from "./roles";

export type Admin = {
  userId: string;
  email: string;
  role: AdminRole;
  /** Two-step login: "done" = code entered this session; "verify" = has an authenticator, code needed; "setup" = none yet. */
  mfa: "done" | "verify" | "setup";
};

/** How far this session got with two-step login (Supabase MFA assurance levels). */
async function mfaState(): Promise<Admin["mfa"]> {
  const supabase = await createClient();
  const { data } = (await supabase?.auth.mfa.getAuthenticatorAssuranceLevel()) ?? { data: null };
  if (data?.currentLevel === "aal2") return "done";
  return data?.nextLevel === "aal2" ? "verify" : "setup";
}

/** The signed-in AOMI team member, or null (customers are never admins). */
export const getAdmin = cache(async (): Promise<Admin | null> => {
  const user = await getCurrentUser();
  const db = createAdminClient();
  if (!user || !db) return null;
  const { data } = await db
    .from("platform_admins")
    .select("role")
    .eq("user_id", user.id)
    .maybeSingle();
  return data && isAdminRole(data.role)
    ? { userId: user.id, email: user.email ?? "", role: data.role, mfa: await mfaState() }
    : null;
});

/**
 * For admin pages: sign in first. A signed-in login that isn't on the AOMI
 * team goes to /admin-access (it shows which email is signed in, so a wrong
 * login is easy to spot); a team member without the role gets a 404.
 */
export async function requireAdmin(
  action: AdminAction = "view",
): Promise<Admin> {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/admin");
  const admin = await getAdmin();
  if (!admin) redirect("/admin-access");
  // Every AOMI team member uses two-step login (password + authenticator code).
  if (admin.mfa !== "done") redirect("/admin-mfa");
  if (!adminCan(admin.role, action)) notFound();
  return admin;
}

/** For admin server actions: the admin if allowed, else null. */
export async function adminFor(action: AdminAction): Promise<Admin | null> {
  const admin = await getAdmin();
  return admin && admin.mfa === "done" && adminCan(admin.role, action) ? admin : null;
}

/** Write one line to the audit log (who, what, which business/outlet, details). */
export async function audit(
  admin: Admin,
  action: string,
  target: { businessId?: string | null; outletId?: string | null },
  detail: Record<string, unknown> = {},
) {
  await createAdminClient()!
    .from("admin_audit")
    .insert({
      admin_id: admin.userId,
      admin_email: admin.email,
      action,
      business_id: target.businessId ?? null,
      outlet_id: target.outletId ?? null,
      detail,
    });
}
