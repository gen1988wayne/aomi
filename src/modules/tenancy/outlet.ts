import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isCurrencyCode, type CurrencyCode } from "@/modules/money";
import { getCurrentUser } from "./data";
import { isRole, type Role } from "./roles";

export type OutletContext = {
  userId: string;
  role: Role;
  /** isDemo: the shared demo cafe (resets daily; staff logins and uploads are off). */
  business: { id: string; name: string; isDemo: boolean };
  outlet: {
    id: string;
    name: string;
    currency: CurrencyCode;
    timezone: string;
    brandColor: string;
    theme: "light" | "dark";
  };
};

/**
 * Loads an outlet the signed-in user may access, with their role.
 * 404s for outlets of other businesses (RLS hides them).
 */
export const getOutletContext = cache(async (outletId: string): Promise<OutletContext> => {
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=/app/o/${outletId}`);
  if (!/^[0-9a-f-]{36}$/i.test(outletId)) notFound();
  const supabase = (await createClient())!;
  // Both lookups at once (RLS already limits both to this user).
  const [{ data: outlet }, { data: member }] = await Promise.all([
    supabase
      .from("outlets")
      .select("id, name, currency, timezone, brand_color, theme, business_id, businesses ( id, name, is_demo, suspended_at )")
      .eq("id", outletId)
      .maybeSingle(),
    supabase.from("business_members").select("role, business_id").eq("user_id", user.id),
  ]);
  if (!outlet) notFound();
  const membership = (member ?? []).find((m) => m.business_id === outlet.business_id);
  if (!membership || !isRole(membership.role)) notFound();
  const biz = outlet.businesses as unknown as { id: string; name: string; is_demo?: boolean; suspended_at?: string | null };
  // Suspended by the AOMI team: the owner app is closed until it is reactivated.
  if (biz.suspended_at) redirect("/suspended");
  return {
    userId: user.id,
    role: membership.role,
    business: { id: biz.id, name: biz.name, isDemo: !!biz.is_demo },
    outlet: {
      id: outlet.id,
      name: outlet.name,
      currency: isCurrencyCode(outlet.currency) ? outlet.currency : "MYR",
      timezone: outlet.timezone,
      brandColor: outlet.brand_color,
      theme: outlet.theme === "dark" ? "dark" : "light",
    },
  };
});
