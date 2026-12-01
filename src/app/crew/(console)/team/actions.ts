"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { adminFor, audit } from "@/modules/admin/access";
import { cleanPermissions, CREW_ID_RE, crewEmail, isCrewOnlyEmail } from "@/modules/admin/roles";

export type CrewResult = { ok: true } | { ok: false; error: "notAllowed" | "invalid" | "crewIdTaken" | "password" | "founder" | "self" | "notFound" | "failed" };

const uuid = z.uuid();
/** Temporary and chosen passwords: at least 10 characters. */
const passwordSchema = z.string().min(10).max(72);
const nameSchema = z.string().trim().min(1).max(60);

/** The crew member a founder may change (never a founder, never themselves). */
async function target(userId: string, me: string) {
  if (!uuid.safeParse(userId).success) return { error: "invalid" as const };
  if (userId === me) return { error: "self" as const };
  const { data } = await createAdminClient()!.from("platform_admins").select("user_id, is_founder, crew_id, display_name").eq("user_id", userId).maybeSingle();
  if (!data) return { error: "notFound" as const };
  if (data.is_founder) return { error: "founder" as const };
  return { row: data };
}

/** Founder creates a crew login: crew ID + temporary password (changed at first login). */
export async function createCrew(input: { name: string; crewId: string; password: string; permissions: string[] }): Promise<CrewResult> {
  const admin = await adminFor("crew");
  if (!admin) return { ok: false, error: "notAllowed" };
  const name = nameSchema.safeParse(input?.name);
  const crewId = String(input?.crewId ?? "").trim().toLowerCase();
  if (!name.success || !CREW_ID_RE.test(crewId) || !Array.isArray(input?.permissions)) return { ok: false, error: "invalid" };
  if (!passwordSchema.safeParse(input.password).success) return { ok: false, error: "password" };
  const db = createAdminClient()!;
  const { data: taken } = await db.from("platform_admins").select("user_id").eq("crew_id", crewId).maybeSingle();
  if (taken) return { ok: false, error: "crewIdTaken" };
  const { data: created, error } = await db.auth.admin.createUser({
    email: crewEmail(crewId),
    password: input.password,
    email_confirm: true,
    user_metadata: { display_name: name.data },
    app_metadata: { aomi_crew: true },
  });
  if (error || !created.user) return { ok: false, error: /already/i.test(error?.message ?? "") ? "crewIdTaken" : "failed" };
  const permissions = cleanPermissions(input.permissions);
  const { error: insertError } = await db.from("platform_admins").insert({
    user_id: created.user.id,
    crew_id: crewId,
    display_name: name.data,
    permissions,
    must_change_password: true,
    created_by: admin.userId,
  });
  if (insertError) {
    await db.auth.admin.deleteUser(created.user.id);
    return { ok: false, error: "failed" };
  }
  await audit(admin, "crew.create", {}, { crewId, name: name.data, permissions: permissions.join(", ") });
  revalidatePath("/crew/team");
  return { ok: true };
}

/** Change a crew member's name and what they may do. */
export async function updateCrew(userId: string, input: { name: string; permissions: string[] }): Promise<CrewResult> {
  const admin = await adminFor("crew");
  if (!admin) return { ok: false, error: "notAllowed" };
  const t = await target(userId, admin.userId);
  if ("error" in t) return { ok: false, error: t.error! };
  const name = nameSchema.safeParse(input?.name);
  if (!name.success || !Array.isArray(input?.permissions)) return { ok: false, error: "invalid" };
  const permissions = cleanPermissions(input.permissions);
  const { error } = await createAdminClient()!.from("platform_admins").update({ display_name: name.data, permissions }).eq("user_id", userId);
  if (error) return { ok: false, error: "failed" };
  await audit(admin, "crew.update", {}, { crew: t.row.crew_id ?? t.row.display_name, name: name.data, permissions: permissions.join(", ") });
  revalidatePath("/crew/team");
  return { ok: true };
}

/** Disable (can't log in, history kept) or enable a crew member. */
export async function setCrewDisabled(userId: string, disabled: boolean): Promise<CrewResult> {
  const admin = await adminFor("crew");
  if (!admin) return { ok: false, error: "notAllowed" };
  const t = await target(userId, admin.userId);
  if ("error" in t) return { ok: false, error: t.error! };
  const db = createAdminClient()!;
  // Blocking the login itself also ends any session at its next refresh.
  const { error: banError } = await db.auth.admin.updateUserById(userId, { ban_duration: disabled ? "876000h" : "none" });
  if (banError) return { ok: false, error: "failed" };
  const { error } = await db.from("platform_admins").update({ disabled_at: disabled ? new Date().toISOString() : null }).eq("user_id", userId);
  if (error) return { ok: false, error: "failed" };
  await audit(admin, disabled ? "crew.disable" : "crew.enable", {}, { crew: t.row.crew_id ?? t.row.display_name });
  revalidatePath("/crew/team");
  return { ok: true };
}

/** Forgot password: the founder sets a new temporary one (they change it at next login). */
export async function resetCrewPassword(userId: string, password: string): Promise<CrewResult> {
  const admin = await adminFor("crew");
  if (!admin) return { ok: false, error: "notAllowed" };
  const t = await target(userId, admin.userId);
  if ("error" in t) return { ok: false, error: t.error! };
  if (!passwordSchema.safeParse(password).success) return { ok: false, error: "password" };
  const db = createAdminClient()!;
  const { error } = await db.auth.admin.updateUserById(userId, { password });
  if (error) return { ok: false, error: "failed" };
  await db.from("platform_admins").update({ must_change_password: true, failed_logins: 0, locked_until: null }).eq("user_id", userId);
  await audit(admin, "crew.resetPassword", {}, { crew: t.row.crew_id ?? t.row.display_name });
  revalidatePath("/crew/team");
  return { ok: true };
}

/** Lost phone: remove their authenticator so they set up a new one at next login. */
export async function resetCrewTwoStep(userId: string): Promise<CrewResult> {
  const admin = await adminFor("crew");
  if (!admin) return { ok: false, error: "notAllowed" };
  const t = await target(userId, admin.userId);
  if ("error" in t) return { ok: false, error: t.error! };
  const db = createAdminClient()!;
  const { data } = await db.auth.admin.mfa.listFactors({ userId });
  for (const f of data?.factors ?? []) {
    const { error } = await db.auth.admin.mfa.deleteFactor({ userId, id: f.id });
    if (error) return { ok: false, error: "failed" };
  }
  await audit(admin, "crew.reset2fa", {}, { crew: t.row.crew_id ?? t.row.display_name });
  revalidatePath("/crew/team");
  return { ok: true };
}

/** Remove from the crew. Crew-only logins are deleted; the audit log keeps their actions. */
export async function removeCrew(userId: string): Promise<CrewResult> {
  const admin = await adminFor("crew");
  if (!admin) return { ok: false, error: "notAllowed" };
  const t = await target(userId, admin.userId);
  if ("error" in t) return { ok: false, error: t.error! };
  const db = createAdminClient()!;
  const { data: u } = await db.auth.admin.getUserById(userId);
  const { error } = await db.from("platform_admins").delete().eq("user_id", userId);
  if (error) return { ok: false, error: "failed" };
  if (isCrewOnlyEmail(u.user?.email)) await db.auth.admin.deleteUser(userId);
  await audit(admin, "crew.remove", {}, { crew: t.row.crew_id ?? t.row.display_name });
  revalidatePath("/crew/team");
  return { ok: true };
}
