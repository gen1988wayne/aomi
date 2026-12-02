"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { endPortalSession } from "@/modules/accounts/portal";
import { safeNextPath } from "@/lib/safe-next";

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
  const supabase = await createClient();
  if (!supabase) return { error: "notConfigured", email: rawEmail };
  const { error } = await supabase.auth.signInWithPassword({ email: e.data, password: pw.data });
  if (error) return { error: error.code === "invalid_credentials" ? "invalid" : error.code === "user_banned" ? "disabled" : "generic", email: rawEmail };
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
