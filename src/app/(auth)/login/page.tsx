import { redirect } from "next/navigation";
import { AuthForm } from "../AuthForm";
import { PortalUnlock } from "../PortalUnlock";
import { signIn } from "../actions";
import { safeNextPath } from "@/lib/safe-next";
import { createClient } from "@/lib/supabase/server";
import { formatPhone, isPhoneOnlyEmail } from "@/modules/accounts/phone";
import { isPairedBrowser } from "@/modules/cafe/device";
import { getCurrentUser, listMyBusinesses } from "@/modules/tenancy/data";
import { SignedInCard } from "../SignedInCard";

/**
 * One login page, two doors: "Log in" opens the café screen (?next=/app),
 * "Backend Portal" opens the owner's portal (?next=/portal).
 */
export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next, again } = await searchParams;
  const to = safeNextPath(next, "/app");
  const area = to.startsWith("/portal") ? "portal" : "cafe";
  const user = await getCurrentUser();
  if (area === "cafe") {
    // A paired café tablet uses the staff PIN screen; someone already logged in goes straight in.
    if (await isPairedBrowser()) redirect("/cafe");
    if (user) {
      const businesses = await listMyBusinesses(user.id);
      const login = await loginName(user.id, user.email);
      return <SignedInCard login={login} hasCafe={businesses.length > 0} continueTo={businesses.length ? to : "/onboarding"} next={to} />;
    }
  }
  // Already logged in as an owner (e.g. on the café screen): only the password is needed.
  if (area === "portal" && user && again) {
    const { data } = await (await createClient())!.from("profiles").select("display_name").eq("id", user.id).maybeSingle();
    const login = await loginName(user.id, user.email);
    return <PortalUnlock name={data?.display_name?.trim() || login.split("@")[0]} login={login} next={to} />;
  }
  if (area === "portal" && user && !again) redirect(to);
  return <AuthForm mode="signIn" action={signIn} next={to} area={area} />;
}

/** How this person logs in: their phone number, or their email for older accounts. */
async function loginName(userId: string, email: string | null): Promise<string> {
  const { data } = await (await createClient())!.from("profiles").select("phone").eq("id", userId).maybeSingle();
  return formatPhone(data?.phone) || (isPhoneOnlyEmail(email) ? "" : (email ?? ""));
}
