import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isCurrencyCode, type CurrencyCode } from "@/modules/money";
import { getCurrentUser } from "./data";
import { isRole, type Role } from "./roles";

export type OutletContext = {
  userId: string;
  role: Role;
  business: { id: string; name: string };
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
  const { data: outlet } = await supabase
    .from("outlets")
    .select("id, name, currency, timezone, brand_color, theme, business_id, businesses ( id, name )")
    .eq("id", outletId)
    .maybeSingle();
  if (!outlet) notFound();
  const { data: member } = await supabase
    .from("business_members")
    .select("role")
    .eq("business_id", outlet.business_id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!member || !isRole(member.role)) notFound();
  const biz = outlet.businesses as unknown as { id: string; name: string };
  return {
    userId: user.id,
    role: member.role,
    business: { id: biz.id, name: biz.name },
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
