"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { credentialsSchema } from "@/modules/tenancy/schemas";
import { safeNextPath } from "@/lib/safe-next";
import { allowRate, allowRateForIp } from "@/modules/security/rate-limit";

export type AuthState = { error?: string; info?: string; email?: string };

export async function signIn(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const parsed = credentialsSchema.safeParse({ email: formData.get("email"), password: formData.get("password") });
  const email = String(formData.get("email") ?? "");
  if (!parsed.success) return { error: parsed.error.issues[0].message, email };
  // Supabase sees our server's address, not the visitor's, so limit guessing here.
  if (!(await allowRateForIp("ownerLoginIp")) || !(await allowRate("ownerLoginEmail", parsed.data.email))) return { error: "tooMany", email };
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
  if (!(await allowRateForIp("ownerSignupIp"))) return { error: "tooMany", email };
  const supabase = await createClient();
  if (!supabase) return { error: "notConfigured", email };
  const h = await headers();
  const origin = h.get("origin") ?? `https://${h.get("host")}`;
  const { data, error } = await supabase.auth.signUp({
    ...parsed.data,
    options: { emailRedirectTo: `${origin}/auth/callback?next=/onboarding` },
  });
  if (error) return { error: error.code === "weak_password" ? "weakPassword" : "generic", email };
  // With email confirmation on, there is no session until the link is tapped.
  if (!data.session) return { info: "checkEmail", email };
  redirect("/onboarding");
}
