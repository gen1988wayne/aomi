"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { ADDONS, type AddonId } from "@/config/pricing";
import { adminFor, audit } from "@/modules/admin/access";
import { findUserByEmail } from "@/modules/admin/data";
import { ADDON_STATES, ADMIN_ROLES } from "@/modules/admin/roles";
import { FEATURES } from "@/modules/features/features";
import { planSettingsSchema } from "@/modules/plans/plans";

export type AdminResult =
  | { ok: true }
  | {
      ok: false;
      error:
        | "notAllowed"
        | "invalid"
        | "notFound"
        | "noAccount"
        | "self"
        | "lastSuper"
        | "failed";
    };

const uuid = z.uuid();
const ADDON_IDS = [
  "all_in_pro",
  ...(Object.keys(ADDONS) as AddonId[]),
] as const;

async function outletBusiness(outletId: string): Promise<string | null> {
  const { data } = await createAdminClient()!
    .from("outlets")
    .select("business_id")
    .eq("id", outletId)
    .maybeSingle();
  return data?.business_id ?? null;
}

const addonSchema = z.object({
  outletId: uuid,
  addon: z.enum(ADDON_IDS),
  state: z.enum(ADDON_STATES),
  /** Days from today until it ends; null = no end date. */
  days: z.number().int().min(1).max(3660).nullable(),
  note: z.string().trim().max(200),
});

/** Give, extend or switch off a plan / add-on for one outlet. */
export async function setOutletAddon(
  input: z.input<typeof addonSchema>,
): Promise<AdminResult> {
  const admin = await adminFor("manage");
  if (!admin) return { ok: false, error: "notAllowed" };
  const p = addonSchema.safeParse(input);
  if (!p.success) return { ok: false, error: "invalid" };
  const d = p.data;
  const businessId = await outletBusiness(d.outletId);
  if (!businessId) return { ok: false, error: "notFound" };
  const db = createAdminClient()!;
  const end = d.days
    ? new Date(Date.now() + d.days * 86400_000).toISOString()
    : null;
  const { error } =
    d.state === "off"
      ? await db
          .from("outlet_addons")
          .update({
            status: "cancelled",
            note: d.note || null,
            updated_at: new Date().toISOString(),
          })
          .eq("outlet_id", d.outletId)
          .eq("addon", d.addon)
      : await db.from("outlet_addons").upsert({
          outlet_id: d.outletId,
          business_id: businessId,
          addon: d.addon,
          status: d.state,
          current_period_end: end,
          source: "admin",
          note: d.note || null,
          updated_at: new Date().toISOString(),
        });
  if (error) return { ok: false, error: "failed" };
  await audit(
    admin,
    d.state === "off" ? "addon.off" : "addon.set",
    { businessId, outletId: d.outletId },
    { addon: d.addon, state: d.state, days: d.days, note: d.note },
  );
  revalidatePath(`/admin/businesses/${businessId}`);
  return { ok: true };
}

/** Change an outlet's feature switches (the same ones the owner sees in Settings → Features). */
export async function setOutletFeatures(
  outletId: string,
  features: Record<string, boolean>,
): Promise<AdminResult> {
  const admin = await adminFor("manage");
  if (!admin) return { ok: false, error: "notAllowed" };
  if (
    !uuid.safeParse(outletId).success ||
    !features ||
    typeof features !== "object"
  )
    return { ok: false, error: "invalid" };
  const db = createAdminClient()!;
  const { data: o } = await db
    .from("outlets")
    .select("business_id, features")
    .eq("id", outletId)
    .maybeSingle();
  if (!o) return { ok: false, error: "notFound" };
  const base =
    o.features && typeof o.features === "object" && !Array.isArray(o.features)
      ? (o.features as Record<string, unknown>)
      : {};
  const patch = Object.fromEntries(
    FEATURES.filter((f) => typeof features[f] === "boolean").map((f) => [
      f,
      features[f],
    ]),
  );
  const changed = Object.fromEntries(
    Object.entries(patch).filter(([k, v]) => (base[k] !== false) !== v),
  );
  const { error } = await db
    .from("outlets")
    .update({ features: { ...base, ...patch } })
    .eq("id", outletId);
  if (error) return { ok: false, error: "failed" };
  if (Object.keys(changed).length)
    await audit(
      admin,
      "features.set",
      { businessId: o.business_id, outletId },
      changed,
    );
  revalidatePath(`/admin/businesses/${o.business_id}`);
  return { ok: true };
}

/** Suspend (owner app and customer ordering stop) or reactivate a business. */
export async function setSuspended(
  businessId: string,
  suspend: boolean,
  reason: string,
): Promise<AdminResult> {
  const admin = await adminFor("manage");
  if (!admin) return { ok: false, error: "notAllowed" };
  const r = z.string().trim().max(200).safeParse(reason);
  if (!uuid.safeParse(businessId).success || !r.success || (suspend && !r.data))
    return { ok: false, error: "invalid" };
  const db = createAdminClient()!;
  const { data: b } = await db
    .from("businesses")
    .select("is_demo")
    .eq("id", businessId)
    .maybeSingle();
  if (!b) return { ok: false, error: "notFound" };
  if (b.is_demo && suspend) return { ok: false, error: "invalid" };
  const { error } = await db
    .from("businesses")
    .update(
      suspend
        ? { suspended_at: new Date().toISOString(), suspended_reason: r.data }
        : { suspended_at: null, suspended_reason: null },
    )
    .eq("id", businessId);
  if (error) return { ok: false, error: "failed" };
  await audit(
    admin,
    suspend ? "business.suspend" : "business.reactivate",
    { businessId },
    suspend ? { reason: r.data } : {},
  );
  revalidatePath(`/admin/businesses/${businessId}`);
  return { ok: true };
}

/** Internal note on a business (only the AOMI team sees it). */
export async function addNote(
  businessId: string,
  body: string,
): Promise<AdminResult> {
  const admin = await adminFor("manage");
  if (!admin) return { ok: false, error: "notAllowed" };
  const b = z.string().trim().min(1).max(2000).safeParse(body);
  if (!uuid.safeParse(businessId).success || !b.success)
    return { ok: false, error: "invalid" };
  const { error } = await createAdminClient()!
    .from("admin_notes")
    .insert({
      business_id: businessId,
      admin_id: admin.userId,
      admin_email: admin.email,
      body: b.data,
    });
  if (error) return { ok: false, error: "failed" };
  revalidatePath(`/admin/businesses/${businessId}`);
  return { ok: true };
}

// ------------------------------------------------------------------ AOMI team (super only)

/** Add someone to the AOMI team. They must already have an AOMI login (sign up first). */
export async function addTeamMember(
  email: string,
  role: string,
): Promise<AdminResult> {
  const admin = await adminFor("team");
  if (!admin) return { ok: false, error: "notAllowed" };
  const e = z.email().safeParse(String(email ?? "").trim());
  const r = z.enum(ADMIN_ROLES).safeParse(role);
  if (!e.success || !r.success) return { ok: false, error: "invalid" };
  const u = await findUserByEmail(e.data);
  if (!u) return { ok: false, error: "noAccount" };
  const { error } = await createAdminClient()!
    .from("platform_admins")
    .upsert({ user_id: u.id, role: r.data, created_by: admin.userId });
  if (error) return { ok: false, error: "failed" };
  await audit(admin, "team.set", {}, { email: u.email, role: r.data });
  revalidatePath("/admin/team");
  return { ok: true };
}

export async function removeTeamMember(userId: string): Promise<AdminResult> {
  const admin = await adminFor("team");
  if (!admin) return { ok: false, error: "notAllowed" };
  if (!uuid.safeParse(userId).success) return { ok: false, error: "invalid" };
  if (userId === admin.userId) return { ok: false, error: "self" };
  const db = createAdminClient()!;
  const { data: rows } = await db
    .from("platform_admins")
    .select("user_id, role");
  const target = (rows ?? []).find((r) => r.user_id === userId);
  if (!target) return { ok: false, error: "notFound" };
  if (
    target.role === "super" &&
    (rows ?? []).filter((r) => r.role === "super").length <= 1
  )
    return { ok: false, error: "lastSuper" };
  const { error } = await db
    .from("platform_admins")
    .delete()
    .eq("user_id", userId);
  if (error) return { ok: false, error: "failed" };
  await audit(admin, "team.remove", {}, { userId });
  revalidatePath("/admin/team");
  return { ok: true };
}

// ------------------------------------------------------------------ plans & prices (super only)

/** Save prices, free-plan limits, trials and the "Enforce plans" switch. */
export async function savePlans(input: unknown, enforced: boolean): Promise<AdminResult> {
  const admin = await adminFor("team");
  if (!admin) return { ok: false, error: "notAllowed" };
  const p = planSettingsSchema.safeParse(input);
  if (!p.success || typeof enforced !== "boolean") return { ok: false, error: "invalid" };
  const db = createAdminClient()!;
  const { data: before } = await db.from("platform_settings").select("key, value").in("key", ["plans", "enforce_plans"]);
  const wasEnforced = (before ?? []).find((r) => r.key === "enforce_plans")?.value === true;
  const now = new Date().toISOString();
  const { error } = await db.from("platform_settings").upsert([
    { key: "plans", value: p.data, updated_at: now, updated_by: admin.userId },
    { key: "enforce_plans", value: enforced, updated_at: now, updated_by: admin.userId },
  ]);
  if (error) return { ok: false, error: "failed" };
  await audit(admin, "plans.set", {}, {
    enforce: enforced !== wasEnforced ? (enforced ? "on" : "off") : undefined,
    proMonthly: p.data.pro.monthly.MYR / 100,
    freeTables: p.data.limits.freeTables,
  });
  // Prices show on the homepage and every owner's Plan page.
  revalidatePath("/", "layout");
  return { ok: true };
}

/** A team member lost their phone: remove their authenticator so they set up a new one at next login. */
export async function resetTeamTwoStep(userId: string): Promise<AdminResult> {
  const admin = await adminFor("team");
  if (!admin) return { ok: false, error: "notAllowed" };
  if (!uuid.safeParse(userId).success) return { ok: false, error: "invalid" };
  if (userId === admin.userId) return { ok: false, error: "self" };
  const db = createAdminClient()!;
  const { data: member } = await db.from("platform_admins").select("user_id").eq("user_id", userId).maybeSingle();
  if (!member) return { ok: false, error: "notFound" };
  const { data } = await db.auth.admin.mfa.listFactors({ userId });
  for (const f of data?.factors ?? []) {
    const { error } = await db.auth.admin.mfa.deleteFactor({ userId, id: f.id });
    if (error) return { ok: false, error: "failed" };
  }
  await audit(admin, "team.reset2fa", {}, { userId });
  revalidatePath("/admin/team");
  return { ok: true };
}
