"use server";
import { randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { normalizePhone, PHONE_LOGIN_DOMAIN } from "@/modules/accounts/phone";
import { startPortalSession } from "@/modules/accounts/portal";
import { safeNextPath } from "@/lib/safe-next";
import { getCurrentUser } from "@/modules/tenancy/data";

export type AuthState = { error?: string; info?: string; login?: string; name?: string; email?: string };

const password = z.string().min(8, "weakPassword").max(200, "weakPassword");
const email = z.string().trim().toLowerCase().pipe(z.email("emailInvalid"));

/** The login email behind a phone number (phone-only owners have a hidden one), or null. */
async function emailForPhone(phone: string): Promise<string | null> {
  const admin = createAdminClient();
  if (!admin) return null;
  const { data } = await admin.from("profiles").select("id").eq("phone", phone).maybeSingle();
  if (!data) return null;
  return (await admin.auth.admin.getUserById(data.id)).data.user?.email ?? null;
}

/** Log in with a phone number (or the email used before) and password. */
export async function signIn(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const login = String(formData.get("login") ?? "").trim();
  const pw = password.safeParse(formData.get("password"));
  if (!pw.success) return { error: "invalid", login };
  let loginEmail: string | null;
  if (login.includes("@")) {
    const e = email.safeParse(login);
    if (!e.success) return { error: "emailInvalid", login };
    loginEmail = e.data;
  } else {
    const phone = normalizePhone(login);
    if (!phone) return { error: "phoneInvalid", login };
    loginEmail = await emailForPhone(phone);
    // Same answer as a wrong password: don't reveal which numbers have accounts.
    if (!loginEmail) return { error: "invalid", login };
  }
  const supabase = await createClient();
  if (!supabase) return { error: "notConfigured", login };
  const { data, error } = await supabase.auth.signInWithPassword({ email: loginEmail, password: pw.data });
  if (error || !data.user) return { error: error?.code === "invalid_credentials" ? "invalid" : error?.code === "user_banned" ? "disabled" : "generic", login };
  await startPortalSession(data.user.id);
  redirect(safeNextPath(formData.get("next"), "/portal"));
}

/** Sign up with name, phone number and own password; email is optional (for password reset). */
export async function signUp(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const name = String(formData.get("name") ?? "").trim().slice(0, 60);
  const login = String(formData.get("login") ?? "").trim();
  const rawEmail = String(formData.get("email") ?? "").trim();
  const back = { login, name, email: rawEmail };
  if (!name) return { ...back, error: "nameRequired" };
  const phone = normalizePhone(login);
  if (!phone) return { ...back, error: "phoneInvalid" };
  const pw = password.safeParse(formData.get("password"));
  if (!pw.success) return { ...back, error: "weakPassword" };
  const e = rawEmail ? email.safeParse(rawEmail) : null;
  if (e && !e.success) return { ...back, error: "emailInvalid" };

  const admin = createAdminClient();
  const supabase = await createClient();
  if (!admin || !supabase) return { ...back, error: "notConfigured" };
  if ((await admin.from("profiles").select("id").eq("phone", phone).maybeSingle()).data) return { ...back, error: "phoneTaken" };

  let userId: string;
  let needsEmail = false;
  if (e?.success) {
    // With an email: normal sign-up (follows the project's email-confirmation setting).
    const h = await headers();
    const origin = h.get("origin") ?? `https://${h.get("host")}`;
    const { data, error } = await supabase.auth.signUp({
      email: e.data,
      password: pw.data,
      options: { emailRedirectTo: `${origin}/auth/callback?next=/onboarding`, data: { display_name: name } },
    });
    if (error || !data.user) return { ...back, error: error?.code === "weak_password" ? "weakPassword" : error?.code === "user_already_exists" ? "emailTaken" : "generic" };
    // Supabase answers "ok" without identities when the email already has an account.
    if (!data.user.identities?.length) return { ...back, error: "emailTaken" };
    userId = data.user.id;
    needsEmail = !data.session;
  } else {
    // Phone only: a hidden login email nobody sees or uses.
    const { data, error } = await admin.auth.admin.createUser({
      email: `o-${randomUUID().replace(/-/g, "").slice(0, 16)}@${PHONE_LOGIN_DOMAIN}`,
      password: pw.data,
      email_confirm: true,
      user_metadata: { display_name: name },
    });
    if (error || !data.user) return { ...back, error: error?.code === "weak_password" ? "weakPassword" : "generic" };
    userId = data.user.id;
  }
  const { error: pErr } = await admin.from("profiles").upsert({ id: userId, display_name: name, phone });
  if (pErr) {
    // Someone took the number a moment ago: undo the new login.
    await admin.auth.admin.deleteUser(userId);
    return { ...back, error: pErr.code === "23505" ? "phoneTaken" : "generic" };
  }
  if (needsEmail) return { ...back, info: "checkEmail" };
  if (!e?.success) {
    const { data } = await admin.auth.admin.getUserById(userId);
    const { error } = await supabase.auth.signInWithPassword({ email: data.user!.email!, password: pw.data });
    if (error) return { ...back, error: "generic" };
  }
  await startPortalSession(userId);
  redirect("/onboarding");
}

/**
 * Already signed in (e.g. on the café screen) and opening the Backend Portal:
 * just type your password once on this device.
 */
export async function unlockPortal(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const user = await getCurrentUser();
  const supabase = await createClient();
  if (!user?.email || !supabase) return { error: "generic" };
  const pw = String(formData.get("password") ?? "");
  const { error } = await supabase.auth.signInWithPassword({ email: user.email, password: pw });
  if (error) return { error: error.code === "invalid_credentials" ? "wrongPassword" : "generic" };
  await startPortalSession(user.id);
  redirect(safeNextPath(formData.get("next"), "/portal"));
}

/** "Not you?": sign out here and show the normal login. */
export async function switchAccount(formData: FormData) {
  const supabase = await createClient();
  await supabase?.auth.signOut({ scope: "local" });
  redirect(`/login?next=${encodeURIComponent(safeNextPath(formData.get("next"), "/portal"))}`);
}
