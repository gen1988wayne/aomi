import "server-only";
import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/modules/tenancy/data";
import { adminCan, type AdminAction } from "./roles";

export type Admin = {
  userId: string;
  email: string;
  name: string;
  crewId: string | null;
  isFounder: boolean;
  permissions: string[];
  /** Must choose a new password (first login with the founder's temporary one). */
  mustChangePassword: boolean;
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

/** The signed-in AOMI crew member (disabled crew don't count), or null. */
export const getAdmin = cache(async (): Promise<Admin | null> => {
  const user = await getCurrentUser();
  const db = createAdminClient();
  if (!user || !db) return null;
  const { data } = await db
    .from("platform_admins")
    .select("is_founder, permissions, display_name, crew_id, disabled_at, must_change_password")
    .eq("user_id", user.id)
    .maybeSingle();
  if (!data || data.disabled_at) return null;
  return {
    userId: user.id,
    email: user.email ?? "",
    name: data.display_name || data.crew_id || user.email || "",
    crewId: data.crew_id,
    isFounder: data.is_founder,
    permissions: data.permissions ?? [],
    mustChangePassword: data.must_change_password,
    mfa: await mfaState(),
  };
});

/**
 * For crew pages: crew login first, then a new password (first time), then
 * two-step login. A crew member without the permission gets a 404.
 */
export async function requireAdmin(action: AdminAction = "view"): Promise<Admin> {
  const user = await getCurrentUser();
  if (!user) redirect("/crew/login");
  const admin = await getAdmin();
  if (!admin) redirect("/crew/login?e=notCrew");
  if (admin.mustChangePassword) redirect("/crew/password");
  if (admin.mfa !== "done") redirect("/crew/mfa");
  if (!adminCan(admin, action)) notFound();
  return admin;
}

/** For crew server actions: the crew member if allowed (and fully signed in), else null. */
export async function adminFor(action: AdminAction): Promise<Admin | null> {
  const admin = await getAdmin();
  return admin && !admin.mustChangePassword && admin.mfa === "done" && adminCan(admin, action) ? admin : null;
}

/** Write one line to the audit log (who, what, which business/outlet, details). */
export async function audit(admin: Pick<Admin, "userId" | "email" | "name">, action: string, target: { businessId?: string | null; outletId?: string | null }, detail: Record<string, unknown> = {}) {
  await createAdminClient()!
    .from("admin_audit")
    .insert({
      admin_id: admin.userId,
      admin_email: admin.name && admin.name !== admin.email ? `${admin.name} (${admin.email.endsWith(".invalid") ? "crew" : admin.email})` : admin.email,
      action,
      business_id: target.businessId ?? null,
      outlet_id: target.outletId ?? null,
      detail,
    });
}
