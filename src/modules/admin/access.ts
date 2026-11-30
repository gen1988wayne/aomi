import "server-only";
import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUser } from "@/modules/tenancy/data";
import {
  adminCan,
  isAdminRole,
  type AdminAction,
  type AdminRole,
} from "./roles";

export type Admin = { userId: string; email: string; role: AdminRole };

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
    ? { userId: user.id, email: user.email ?? "", role: data.role }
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
  if (!adminCan(admin.role, action)) notFound();
  return admin;
}

/** For admin server actions: the admin if allowed, else null. */
export async function adminFor(action: AdminAction): Promise<Admin | null> {
  const admin = await getAdmin();
  return admin && adminCan(admin.role, action) ? admin : null;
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
