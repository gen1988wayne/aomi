"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { isLocale, LOCALE_COOKIE } from "@/modules/i18n/config";
import { createClient } from "@/lib/supabase/server";
import { endPortalSession } from "@/modules/accounts/portal";
import { isPairedBrowser } from "@/modules/cafe/device";

export async function setLocale(formData: FormData) {
  const locale = formData.get("locale");
  if (!isLocale(locale)) return;
  (await cookies()).set(LOCALE_COOKIE, locale, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
}

export async function signOut() {
  const supabase = await createClient();
  await supabase?.auth.signOut();
  await endPortalSession();
  redirect((await isPairedBrowser()) ? "/cafe" : "/");
}
