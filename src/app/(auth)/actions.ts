"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { endPortalSession } from "@/modules/accounts/portal";
import { safeNextPath } from "@/lib/safe-next";
import { allowRate, allowRateForIp } from "@/modules/security/rate-limit";
import { isLikelyBot } from "@/modules/security/bot-check";

export type AuthState = { error?: string; info?: string; email?: string; name?: string };

const password = z.string().min(8, "weakPassword").max(200, "weakPassword");
const email = z.string().trim().toLowerCase().pipe(z.email("emailInvalid"));

/** Business login: email + password. Opens the café screen (or where `next` says). */
export async function signIn(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const rawEmail = String(formData.get("email") ?? "").trim();
  const e = email.safeParse(rawEmail);
  if (!e.success) return { error: "emailInvalid", email: rawEmail };
  const pw = password.safeParse(formData.get("password"));
  if (!pw.success) return { error: "invalid", email: rawEmail };
  // Supabase sees our server's address, not the visitor's, so limit guessing here.
  if (await isLikelyBot()) return { error: "robot", email: rawEmail };
  if (!(await allowRateForIp("ownerLoginIp")) || !(await allowRate("ownerLoginEmail", e.data))) return { error: "tooManyTries", email: rawEmail };
  const supabase = await createClient();
  if (!supabase) return { error: "notConfigured", email: rawEmail };
  const { error } = await supabase.auth.signInWithPassword({ email: e.data, password: pw.data });
  if (error) return { error: error.code === "invalid_credentials" ? "invalid" : error.code === "user_banned" ? "disabled" : error.code === "email_not_confirmed" ? "notConfirmed" : "generic", email: rawEmail };
  await endPortalSession();
  redirect(safeNextPath(formData.get("next"), "/app"));
}

/** Sign up with the business email and a password (and the owner's name). */
export async function signUp(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const name = String(formData.get("name") ?? "").trim().slice(0, 60);
  const rawEmail = String(formData.get("email") ?? "").trim();
  const back = { name, email: rawEmail };
  if (!name) return { ...back, error: "nameRequired" };
  const e = email.safeParse(rawEmail);
  if (!e.success) return { ...back, error: "emailInvalid" };
  const pw = password.safeParse(formData.get("password"));
  if (!pw.success) return { ...back, error: "weakPassword" };
  if (await isLikelyBot()) return { ...back, error: "robot" };
  if (!(await allowRateForIp("ownerSignupIp"))) return { ...back, error: "tooManyTries" };
  const supabase = await createClient();
  if (!supabase) return { ...back, error: "notConfigured" };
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
  if (!data.session) return { ...back, info: "checkEmail" };
  await supabase.from("profiles").update({ display_name: name }).eq("id", data.user.id);
  redirect("/onboarding");
}

/** "Log in with another account": sign out here and show the login. */
export async function switchAccount(formData: FormData) {
  const supabase = await createClient();
  await supabase?.auth.signOut({ scope: "local" });
  await endPortalSession();
  redirect(`/login?next=${encodeURIComponent(safeNextPath(formData.get("next"), "/app"))}`);
}

/** "Forgot password": email a reset link. Same answer whether or not the email has an account. */
export async function requestPasswordReset(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const rawEmail = String(formData.get("email") ?? "").trim();
  const e = email.safeParse(rawEmail);
  if (!e.success) return { error: "emailInvalid", email: rawEmail };
  if (await isLikelyBot()) return { error: "robot", email: rawEmail };
  // Each email costs from the project's email quota: stop one visitor from using it all up.
  if (!(await allowRateForIp("authEmailIp")) || !(await allowRate("authEmailAddress", e.data))) return { error: "tooMany", email: rawEmail };
  const supabase = await createClient();
  if (!supabase) return { error: "notConfigured", email: rawEmail };
  const h = await headers();
  const origin = h.get("origin") ?? `https://${h.get("host")}`;
  const { error } = await supabase.auth.resetPasswordForEmail(e.data, { redirectTo: `${origin}/auth/callback?next=/reset-password` });
  if (error?.status === 429) return { error: "tooMany", email: rawEmail };
  return { info: "resetSent", email: rawEmail };
}

/** After tapping the email link: choose a new password (the link signed this browser in). */
export async function setNewPassword(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const pw = password.safeParse(formData.get("password"));
  if (!pw.success) return { error: "weakPassword" };
  if (pw.data !== String(formData.get("password2") ?? "")) return { error: "mismatch" };
  const supabase = await createClient();
  if (!supabase) return { error: "notConfigured" };
  const { data } = await supabase.auth.getUser();
  if (!data.user) return { error: "resetLink" };
  const { error } = await supabase.auth.updateUser({ password: pw.data });
  if (error) return { error: error.code === "same_password" ? "samePassword" : error.code === "weak_password" ? "weakPassword" : "generic" };
  await endPortalSession();
  redirect("/app");
}

/** "Didn't get the email?": send the sign-up confirmation again. */
export async function resendConfirmation(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const rawEmail = String(formData.get("email") ?? "").trim();
  const e = email.safeParse(rawEmail);
  if (!e.success) return { error: "emailInvalid", email: rawEmail };
  if (await isLikelyBot()) return { error: "robot", email: rawEmail };
  // Each email costs from the project's email quota: stop one visitor from using it all up.
  if (!(await allowRateForIp("authEmailIp")) || !(await allowRate("authEmailAddress", e.data))) return { error: "tooMany", email: rawEmail };
  const supabase = await createClient();
  if (!supabase) return { error: "notConfigured", email: rawEmail };
  const h = await headers();
  const origin = h.get("origin") ?? `https://${h.get("host")}`;
  const { error } = await supabase.auth.resend({ type: "signup", email: e.data, options: { emailRedirectTo: `${origin}/auth/callback?next=/onboarding` } });
  if (error?.status === 429) return { error: "tooMany", email: rawEmail };
  return { info: "confirmSent", email: rawEmail };
}
