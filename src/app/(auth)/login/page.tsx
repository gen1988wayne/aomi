import { redirect } from "next/navigation";
import { AuthForm } from "../AuthForm";
import { SignedInCard } from "../SignedInCard";
import { signIn } from "../actions";
import { safeNextPath } from "@/lib/safe-next";
import { getCurrentUser, listMyBusinesses } from "@/modules/tenancy/data";

/**
 * Business login (email + password), two doors: "Log in" opens the café screen
 * (?next=/app), "Backend Portal" (?next=/portal) then asks for an ID + PIN.
 */
export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next, e } = await searchParams;
  const notice = e === "resetLink" || e === "confirmLink" ? e : null;
  const to = safeNextPath(next, "/app");
  const area = to.startsWith("/portal") ? "portal" : "cafe";
  const user = await getCurrentUser();
  if (user && area === "portal") redirect(`/portal/unlock?next=${encodeURIComponent(to)}`);
  if (user) {
    const businesses = await listMyBusinesses(user.id);
    return <SignedInCard login={user.email ?? ""} hasCafe={businesses.length > 0} continueTo={businesses.length ? to : "/onboarding"} next={to} />;
  }
  return <AuthForm mode="signIn" action={signIn} next={to} area={area} notice={notice} />;
}
