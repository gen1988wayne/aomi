"use server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { credentialsSchema } from "@/modules/tenancy/schemas";
import { safeNextPath } from "@/lib/safe-next";
import { siteOrigin } from "@/lib/site";

export type AuthState = { error?: string; info?: string; email?: string };

export async function signIn(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const parsed = credentialsSchema.safeParse({ email: formData.get("email"), password: formData.get("password") });
  const email = String(formData.get("email") ?? "");
  if (!parsed.success) return { error: parsed.error.issues[0].message, email };
  const supabase = await createClient();
  if (!supabase) return { error: "notConfigured", email };
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) return { error: error.code === "invalid_credentials" ? "invalid" : error.code === "user_banned" ? "disabled" : "generic", email };
  redirect(safeNextPath(formData.get("next"), "/app"));
}

export async function signUp(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const parsed = credentialsSchema.safeParse({ email: formData.get("email"), password: formData.get("password") });
  const email = String(formData.get("email") ?? "");
  if (!parsed.success) return { error: parsed.error.issues[0].message, email };
  const supabase = await createClient();
  if (!supabase) return { error: "notConfigured", email };
  // Fixed site origin, not the request's Origin header (which a client can set).
  const origin = await siteOrigin();
  const { data, error } = await supabase.auth.signUp({
    ...parsed.data,
    options: { emailRedirectTo: `${origin}/auth/callback?next=/onboarding` },
  });
  if (error) return { error: error.code === "weak_password" ? "weakPassword" : "generic", email };
  // With email confirmation on, there is no session until the link is tapped.
  if (!data.session) return { info: "checkEmail", email };
  redirect("/onboarding");
}

/**
 * Owner/staff forgot their password: email a reset link. The answer is the same
 * whether or not the email has an account, so nobody can test which emails exist.
 */
export async function requestPasswordReset(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const parsed = credentialsSchema.shape.email.safeParse(formData.get("email"));
  const email = String(formData.get("email") ?? "");
  if (!parsed.success) return { error: "emailInvalid", email };
  const supabase = await createClient();
  if (!supabase) return { error: "notConfigured", email };
  const origin = await siteOrigin();
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data, {
    redirectTo: `${origin}/auth/callback?next=/reset-password`,
  });
  // Too many requests is the only error worth showing; anything else looks like success.
  if (error?.code === "over_email_send_rate_limit" || error?.status === 429) return { error: "tooMany", email };
  return { info: "resetSent", email };
}

/** Second step: the reset link signed this browser in; set the new password. */
export async function setNewPassword(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const password = String(formData.get("password") ?? "");
  if (!credentialsSchema.shape.password.safeParse(password).success) return { error: "weakPassword" };
  if (password !== String(formData.get("confirm") ?? "")) return { error: "mismatch" };
  const supabase = await createClient();
  if (!supabase) return { error: "notConfigured" };
  const { data } = await supabase.auth.getUser();
  if (!data.user) return { error: "linkExpired" };
  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    if (error.code === "same_password") return { error: "samePassword" };
    if (error.code === "weak_password") return { error: "weakPassword" };
    return { error: "generic" };
  }
  redirect("/app");
}
