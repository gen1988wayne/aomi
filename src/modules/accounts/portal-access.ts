import "server-only";
import { redirect } from "next/navigation";
import { isCrewOnlyEmail } from "@/modules/admin/roles";
import { getCurrentUser, listMyBusinesses, type BusinessSummary } from "@/modules/tenancy/data";
import { readPortalSession, type PortalSession } from "./portal";

/**
 * Backend Portal pages: the browser must be logged in with the business email
 * (else the login), and opened with an owner's or manager's ID + PIN (else the
 * "Enter your ID and PIN" page). Managers can't open owner-only pages.
 */
export async function requirePortal(path: string, opts: { ownerOnly?: boolean } = {}): Promise<{ userId: string; email: string | null; businesses: BusinessSummary[]; portal: PortalSession }> {
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(path)}`);
  if (isCrewOnlyEmail(user.email)) redirect("/crew");
  const businesses = await listMyBusinesses(user.id);
  if (businesses.length === 0) redirect("/onboarding");
  const portal = await readPortalSession(user.id);
  const business = portal && businesses.find((b) => b.id === portal.businessId);
  if (!portal || !business) redirect(`/portal/unlock?next=${encodeURIComponent(path)}`);
  if (opts.ownerOnly && portal.role !== "owner") redirect("/portal");
  return { userId: user.id, email: user.email, businesses: [business], portal };
}

/** For portal server actions: the portal session if it is for this business (and owner, when asked). */
export async function portalFor(businessId: string, ownerOnly = false): Promise<PortalSession | null> {
  const user = await getCurrentUser();
  if (!user) return null;
  const p = await readPortalSession(user.id);
  if (!p || p.businessId !== businessId || (ownerOnly && p.role !== "owner")) return null;
  return p;
}
