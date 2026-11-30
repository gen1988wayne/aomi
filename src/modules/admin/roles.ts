/** AOMI team roles in the admin console (browser-safe). */
export const ADMIN_ROLES = ["super", "support", "viewer"] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

export type AdminAction = "view" | "manage" | "team";

/** viewer: read only · support: manage businesses · super: also the AOMI team. */
export function adminCan(role: AdminRole, action: AdminAction): boolean {
  if (action === "view") return true;
  if (action === "manage") return role === "super" || role === "support";
  return role === "super";
}

export const isAdminRole = (v: unknown): v is AdminRole =>
  typeof v === "string" && (ADMIN_ROLES as readonly string[]).includes(v);

/** Add-on choices the AOMI team can set per outlet. "off" cancels it. */
export const ADDON_STATES = ["active", "trialing", "off"] as const;
export type AddonState = (typeof ADDON_STATES)[number];

/** Is an add-on row in force right now (same rule as has_addon in the database)? */
export function addonInForce(
  a: { status: string; currentPeriodEnd: string | null },
  now = Date.now(),
): boolean {
  return (
    (a.status === "active" || a.status === "trialing") &&
    (!a.currentPeriodEnd || new Date(a.currentPeriodEnd).getTime() > now)
  );
}
