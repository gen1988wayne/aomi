"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { audit, getAdmin } from "@/modules/admin/access";
import { findUserByEmail } from "@/modules/admin/data";
import { CREW_LOCK_MINUTES, CREW_MAX_FAILS, loginEmail } from "@/modules/admin/roles";
import { allowRate, allowRateForIp } from "@/modules/security/rate-limit";
import { isLikelyBot } from "@/modules/security/bot-check";

export type CrewLoginState = { error?: "invalid" | "wrong" | "locked" | "disabled" | "notCrew" | "robot" | "failed" };

/** AOMI Crew login: crew ID (or the founder's email) + password. Wrong passwords lock the crew ID for a while. */
export async function crewLogin(_prev: CrewLoginState, form: FormData): Promise<CrewLoginState> {
  const id = String(form.get("login") ?? "");
  const password = String(form.get("password") ?? "");
  const email = loginEmail(id);
  if (!email || !password) return { error: "invalid" };
  // This form signs in any AOMI login (café ones are signed out again), so it gets the café login's guessing limits too.
  if (await isLikelyBot()) return { error: "robot" };
  if (!(await allowRateForIp("ownerLoginIp")) || !(await allowRate("ownerLoginEmail", email))) return { error: "locked" };
  const db = createAdminClient();
  const supabase = await createClient();
  if (!db || !supabase) return { error: "failed" };

  // Find the crew row first (lockout and disabled checks happen before the password is tried).
  const crewId = id.includes("@") ? null : id.trim().toLowerCase();
  let userId: string | null = null;
  if (crewId) {
    const { data } = await db.from("platform_admins").select("user_id").eq("crew_id", crewId).maybeSingle();
    userId = data?.user_id ?? null;
  } else {
    userId = (await findUserByEmail(email))?.id ?? null;
  }
  const { data: row } = userId
    ? await db.from("platform_admins").select("user_id, disabled_at, failed_logins, locked_until").eq("user_id", userId).maybeSingle()
    : { data: null };
  if (row?.locked_until && new Date(row.locked_until) > new Date()) return { error: "locked" };
  if (row?.disabled_at) return { error: "disabled" };

  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    if (row) {
      const fails = row.failed_logins + 1;
      await db
        .from("platform_admins")
        .update({ failed_logins: fails >= CREW_MAX_FAILS ? 0 : fails, locked_until: fails >= CREW_MAX_FAILS ? new Date(Date.now() + CREW_LOCK_MINUTES * 60_000).toISOString() : null })
        .eq("user_id", row.user_id);
      if (fails >= CREW_MAX_FAILS) return { error: "locked" };
    }
    return { error: "wrong" };
  }
  if (!row) {
    // A café login, not crew: don't leave it signed in here.
    await supabase.auth.signOut();
    return { error: "notCrew" };
  }
  await db.from("platform_admins").update({ failed_logins: 0, locked_until: null, last_login_at: new Date().toISOString() }).eq("user_id", row.user_id);
  const admin = await getAdmin();
  if (admin) await audit(admin, "crew.login", {}, {});
  redirect("/crew");
}

export async function crewLogout() {
  const supabase = await createClient();
  await supabase?.auth.signOut();
  redirect("/crew/login");
}

export type PasswordState = { error?: "short" | "mismatch" | "failed" };

/** First login (or after a reset): choose your own password. */
export async function changeCrewPassword(_prev: PasswordState, form: FormData): Promise<PasswordState> {
  const admin = await getAdmin();
  if (!admin) redirect("/crew/login");
  const pw = String(form.get("password") ?? "");
  if (!z.string().min(10).max(72).safeParse(pw).success) return { error: "short" };
  if (pw !== String(form.get("password2") ?? "")) return { error: "mismatch" };
  const db = createAdminClient()!;
  const { error } = await db.auth.admin.updateUserById(admin.userId, { password: pw });
  if (error) return { error: "failed" };
  await db.from("platform_admins").update({ must_change_password: false }).eq("user_id", admin.userId);
  // A new password ends the old sessions: sign straight back in with it (two-step comes next).
  const supabase = await createClient();
  await supabase?.auth.signInWithPassword({ email: admin.email, password: pw });
  await audit(admin, "crew.changePassword", {}, {});
  redirect("/crew");
}
