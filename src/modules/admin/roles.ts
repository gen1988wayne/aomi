/** AOMI Crew access rules (browser-safe). */

/** What a crew member may do (tick boxes). The founder has all of them, plus managing the crew. */
export const CREW_PERMISSIONS = ["view", "plans", "features", "suspend", "notes", "audit", "pricing"] as const;
export type CrewPermission = (typeof CREW_PERMISSIONS)[number];

/** Ready-made sets the founder can start from. */
export const CREW_PRESETS: Record<"viewer" | "support" | "sales" | "manager", readonly CrewPermission[]> = {
  viewer: ["view"],
  support: ["view", "features", "notes"],
  sales: ["view", "plans", "notes"],
  manager: ["view", "plans", "features", "suspend", "notes", "audit"],
};

/** "crew" = manage the AOMI crew itself: founder only. */
export type AdminAction = CrewPermission | "crew";

export type CrewAccess = { isFounder: boolean; permissions: readonly string[] };

export function adminCan(who: CrewAccess, action: AdminAction): boolean {
  if (who.isFounder) return true;
  if (action === "crew") return false;
  return action === "view" || who.permissions.includes(action);
}

/** Keep known permissions only (and always "view"). */
export function cleanPermissions(list: readonly unknown[]): CrewPermission[] {
  const set = new Set(list.filter((p): p is CrewPermission => (CREW_PERMISSIONS as readonly unknown[]).includes(p)));
  set.add("view");
  return CREW_PERMISSIONS.filter((p) => set.has(p));
}

/** Crew IDs: 3–30 characters, lower case letters, digits, dot, dash, underscore (same rule as the database). */
export const CREW_ID_RE = /^[a-z0-9][a-z0-9._-]{2,29}$/;

/** Crew logins made by the founder sign in to Supabase with this hidden address (never shown, never emailed). */
export const CREW_EMAIL_DOMAIN = "crew.aomi.invalid";
export const crewEmail = (crewId: string) => `${crewId}@${CREW_EMAIL_DOMAIN}`;
export const isCrewOnlyEmail = (email: string | null | undefined) => (email ?? "").toLowerCase().endsWith(`@${CREW_EMAIL_DOMAIN}`);

/** A login field holds either a crew ID or an email address. */
export function loginEmail(input: string): string | null {
  const v = input.trim().toLowerCase();
  if (v.includes("@")) return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v : null;
  return CREW_ID_RE.test(v) ? crewEmail(v) : null;
}

/** Wrong passwords before a crew login is blocked for a while. */
export const CREW_MAX_FAILS = 5;
export const CREW_LOCK_MINUTES = 15;

/** Add-on choices the AOMI crew can set per outlet. "off" cancels it. */
export const ADDON_STATES = ["active", "trialing", "off"] as const;
export type AddonState = (typeof ADDON_STATES)[number];

/** Is an add-on row in force right now (same rule as has_addon in the database)? */
export function addonInForce(a: { status: string; currentPeriodEnd: string | null }, now = Date.now()): boolean {
  return (a.status === "active" || a.status === "trialing") && (!a.currentPeriodEnd || new Date(a.currentPeriodEnd).getTime() > now);
}
