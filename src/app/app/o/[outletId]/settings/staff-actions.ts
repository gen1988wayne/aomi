"use server";
import { revalidatePath } from "next/cache";
import { businessHas } from "@/modules/plans/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { PIN_LOGIN_DOMAIN } from "@/modules/cafe/pin";
import { randomUUID } from "node:crypto";
import { addStaffSchema, createdByBusiness, CREATED_BY_KEY, passwordSchema, STAFF_ROLES, type AddStaffInput } from "@/modules/staff/staff";
import { getOutletContext } from "@/modules/tenancy/outlet";
import { portalFor } from "@/modules/accounts/portal-access";
import { can } from "@/modules/tenancy/roles";

export type StaffResult = { ok: true } | { ok: false; error: string };

/** Only owners manage staff. Returns clients and context, or null. */
async function ownerGuard(outletId: string) {
  const ctx = await getOutletContext(outletId);
  // No real staff logins in the shared demo cafe.
  if (!can(ctx.role, "staff.manage") || ctx.business.isDemo) return null;
  // Staff changes: the owner, in the Backend Portal (Owner ID + PIN).
  if (!(await portalFor(ctx.business.id, true))) return null;
  const admin = createAdminClient();
  if (!admin) return null;
  return { ctx, db: (await createClient())!, admin };
}

const done = (outletId: string): StaffResult => {
  revalidatePath(`/portal/o/${outletId}/settings`);
  return { ok: true };
};

async function findUserByEmail(admin: NonNullable<ReturnType<typeof createAdminClient>>, email: string) {
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) return null;
    const hit = data.users.find((u) => u.email?.toLowerCase() === email);
    if (hit) return hit;
    if (data.users.length < 200) return null;
  }
  return null;
}

export async function addStaff(outletId: string, input: AddStaffInput): Promise<StaffResult> {
  const g = await ownerGuard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  // More staff logins than the owner = Staff management add-on (free while AOMI runs in pilot mode).
  if (!(await businessHas(g.ctx.business.id, "staff_management"))) return { ok: false, error: "plan" };
  const p = addStaffSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0].message.match(/^[a-zA-Z]+$/) ? p.error.issues[0].message : "invalid" };
  const d = p.data;
  const bizId = g.ctx.business.id;

  // Outlets must belong to this business.
  if (d.outletIds) {
    const { data: outs } = await g.db.from("outlets").select("id").eq("business_id", bizId).in("id", d.outletIds);
    if ((outs ?? []).length !== d.outletIds.length) return { ok: false, error: "invalid" };
  }

  let userId: string;
  let createdHere = false;
  const created = await g.admin.auth.admin.createUser({
    email: d.email,
    password: d.password,
    email_confirm: true,
    app_metadata: { [CREATED_BY_KEY]: bizId },
    user_metadata: { name: d.name },
  });
  if (created.data.user) {
    userId = created.data.user.id;
    createdHere = true;
  } else {
    // Already has an AOMI login. Either their own account (add them without
    // touching it), or one this business created and later switched off
    // (switch it back on with the new password).
    const existing = await findUserByEmail(g.admin, d.email);
    if (!existing) return { ok: false, error: "failed" };
    userId = existing.id;
    if (createdByBusiness(existing.app_metadata, bizId)) {
      const { error } = await g.admin.auth.admin.updateUserById(userId, { password: d.password, ban_duration: "none", user_metadata: { name: d.name } });
      if (error) return { ok: false, error: "failed" };
    }
  }

  // Insert as the owner, so database rules check ownership again.
  const { error } = await g.db.from("business_members").insert({ business_id: bizId, user_id: userId, role: d.role, outlet_ids: d.outletIds });
  if (error) {
    if (createdHere) await g.admin.auth.admin.deleteUser(userId);
    return { ok: false, error: error.code === "23505" ? "alreadyStaff" : "failed" };
  }
  await g.admin.from("profiles").upsert({ id: userId, display_name: d.name });
  return done(outletId);
}

const uuid = z.uuid();

export async function changeStaffRole(outletId: string, userId: string, role: string): Promise<StaffResult> {
  const g = await ownerGuard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  if (!uuid.safeParse(userId).success || !(STAFF_ROLES as readonly string[]).includes(role) || userId === g.ctx.userId) return { ok: false, error: "invalid" };
  const { data, error } = await g.db
    .from("business_members")
    .update({ role })
    .eq("business_id", g.ctx.business.id)
    .eq("user_id", userId)
    .neq("role", "owner")
    .select("user_id");
  if (error || !data?.length) return { ok: false, error: "failed" };
  return done(outletId);
}

export async function resetStaffPassword(outletId: string, userId: string, password: string): Promise<StaffResult> {
  const g = await ownerGuard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  if (!uuid.safeParse(userId).success) return { ok: false, error: "invalid" };
  if (!passwordSchema.safeParse(password).success) return { ok: false, error: "weakPassword" };
  const { data: u } = await g.admin.auth.admin.getUserById(userId);
  if (!u.user || !createdByBusiness(u.user.app_metadata, g.ctx.business.id)) return { ok: false, error: "ownAccount" };
  const { error } = await g.admin.auth.admin.updateUserById(userId, { password });
  return error ? { ok: false, error: "failed" } : done(outletId);
}

export async function removeStaff(outletId: string, userId: string): Promise<StaffResult> {
  const g = await ownerGuard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  if (!uuid.safeParse(userId).success || userId === g.ctx.userId) return { ok: false, error: "invalid" };
  const bizId = g.ctx.business.id;
  const { data, error } = await g.db.from("business_members").delete().eq("business_id", bizId).eq("user_id", userId).neq("role", "owner").select("user_id");
  if (error || !data?.length) return { ok: false, error: "failed" };
  // Switch off the login if this business created it and they work nowhere else.
  // (Not deleted: orders and removals they made keep pointing at it for the audit trail.)
  const { data: u } = await g.admin.auth.admin.getUserById(userId);
  if (u.user && createdByBusiness(u.user.app_metadata, bizId)) {
    const { count } = await g.admin.from("business_members").select("user_id", { count: "exact", head: true }).eq("user_id", userId);
    if (!count) {
      const { error: banError } = await g.admin.auth.admin.updateUserById(userId, { ban_duration: "876000h" });
      if (banError) return { ok: false, error: "failed" };
    }
  }
  return done(outletId);
}

const pinStaffSchema = z.object({
  name: z.string().trim().min(1, "nameRequired").max(60, "nameRequired"),
  code: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9._-]{1,19}$/, "codeFormat"),
  role: z.enum(STAFF_ROLES),
  outletIds: z.array(z.uuid()).min(1, "pickOutlet").max(100).nullable(),
  pin: z.string().regex(/^[0-9]{4,6}$/, "pinFormat"),
});

/**
 * Add a team member who signs in on the café tablet with a PIN (no email or
 * password). Behind the scenes they get a hidden login nobody can type.
 */
export async function addPinStaff(outletId: string, input: z.input<typeof pinStaffSchema>): Promise<StaffResult> {
  const g = await ownerGuard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  if (!(await businessHas(g.ctx.business.id, "staff_management"))) return { ok: false, error: "plan" };
  const p = pinStaffSchema.safeParse(input);
  if (!p.success) return { ok: false, error: /^[a-zA-Z]+$/.test(p.error.issues[0].message) ? p.error.issues[0].message : "invalid" };
  const d = p.data;
  const bizId = g.ctx.business.id;
  if (d.outletIds) {
    const { data: outs } = await g.db.from("outlets").select("id").eq("business_id", bizId).in("id", d.outletIds);
    if ((outs ?? []).length !== d.outletIds.length) return { ok: false, error: "invalid" };
  }
  const created = await g.admin.auth.admin.createUser({
    email: `s-${randomUUID().replace(/-/g, "").slice(0, 16)}@${PIN_LOGIN_DOMAIN}`,
    password: randomUUID() + randomUUID(),
    email_confirm: true,
    app_metadata: { [CREATED_BY_KEY]: bizId },
    user_metadata: { name: d.name },
  });
  const userId = created.data.user?.id;
  if (!userId) return { ok: false, error: "failed" };
  const undo = async () => {
    await g.admin.from("business_members").delete().eq("business_id", bizId).eq("user_id", userId);
    await g.admin.auth.admin.deleteUser(userId);
  };
  const { error } = await g.db.from("business_members").insert({ business_id: bizId, user_id: userId, role: d.role, outlet_ids: d.outletIds });
  if (error) {
    await g.admin.auth.admin.deleteUser(userId);
    return { ok: false, error: "failed" };
  }
  await g.admin.from("profiles").upsert({ id: userId, display_name: d.name });
  const { error: pinErr } = await g.db.rpc("set_staff_login", { p_business: bizId, p_user: userId, p_code: d.code, p_pin: d.pin });
  if (pinErr) {
    await undo();
    return { ok: false, error: ["pinTaken", "codeTaken", "codeFormat", "pinFormat"].includes(pinErr.hint ?? "") ? pinErr.hint! : "failed" };
  }
  return done(outletId);
}

/** Change a team member's ID and/or PIN (empty PIN = keep the current one). The owner's own too. */
export async function setStaffLogin(outletId: string, userId: string, code: string, pin: string): Promise<StaffResult> {
  const g = await ownerGuard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  if (!uuid.safeParse(userId).success) return { ok: false, error: "invalid" };
  if (pin && !/^[0-9]{4,6}$/.test(pin)) return { ok: false, error: "pinFormat" };
  const { error } = await g.db.rpc("set_staff_login", { p_business: g.ctx.business.id, p_user: userId, p_code: code, p_pin: pin || null });
  if (error) return { ok: false, error: ["pinTaken", "codeTaken", "codeFormat", "pinFormat"].includes(error.hint ?? "") ? error.hint! : "failed" };
  return done(outletId);
}
