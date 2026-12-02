import { redirect } from "next/navigation";
import { AuthForm } from "../AuthForm";
import { PortalUnlock } from "../PortalUnlock";
import { signIn } from "../actions";
import { safeNextPath } from "@/lib/safe-next";
import { createClient } from "@/lib/supabase/server";
import { formatPhone, isPhoneOnlyEmail } from "@/modules/accounts/phone";
import { isPairedBrowser } from "@/modules/cafe/device";
import { getCurrentUser } from "@/modules/tenancy/data";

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
    if (user) redirect(to);
  }
  // Already logged in as an owner (e.g. on the café screen): only the password is needed.
  if (area === "portal" && user && again) {
    const { data } = await (await createClient())!.from("profiles").select("display_name, phone").eq("id", user.id).maybeSingle();
    const login = formatPhone(data?.phone) || (isPhoneOnlyEmail(user.email) ? "" : (user.email ?? ""));
    return <PortalUnlock name={data?.display_name?.trim() || login.split("@")[0]} login={login} next={to} />;
  }
  if (area === "portal" && user && !again) redirect(to);
  return <AuthForm mode="signIn" action={signIn} next={to} area={area} />;
}
