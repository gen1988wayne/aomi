import "server-only";
import { redirect } from "next/navigation";
import { isCrewOnlyEmail } from "@/modules/admin/roles";
import { getCurrentUser, listMyBusinesses, type BusinessSummary } from "@/modules/tenancy/data";
import { hasPortalSession } from "./portal";

/**
 * Backend Portal pages: owners only, logged in with their password on this
 * device (a café tablet signed in with a PIN is sent to the portal login).
 * Staff are sent to the café screen; people without a business to onboarding.
 */
export async function requirePortal(path: string): Promise<{ userId: string; email: string | null; businesses: BusinessSummary[] }> {
  const user = await getCurrentUser();
  const login = `/login?next=${encodeURIComponent(path)}`;
  if (!user) redirect(login);
  if (isCrewOnlyEmail(user.email)) redirect("/crew");
  const businesses = await listMyBusinesses(user.id);
  if (businesses.length === 0) redirect("/onboarding");
  const owned = businesses.filter((b) => b.role === "owner");
  if (owned.length === 0) redirect("/app");
  if (!(await hasPortalSession(user.id))) redirect(`${login}&again=1`);
  return { userId: user.id, email: user.email, businesses: owned };
}

/** For portal server actions: the owner's user id when this is a password-login portal session, else null. */
export async function portalUser(): Promise<string | null> {
  const user = await getCurrentUser();
  return user && (await hasPortalSession(user.id)) ? user.id : null;
}
