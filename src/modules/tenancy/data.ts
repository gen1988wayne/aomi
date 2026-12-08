import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { isCurrencyCode, type CurrencyCode } from "@/modules/money";
import { isRole, type Role } from "./roles";

export type CurrentUser = { id: string; email: string | null };

/** The signed-in user, verified against Supabase Auth. Null when signed out. */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const supabase = await createClient();
  if (!supabase) return null;
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) return null;
  return { id: claims.sub, email: typeof claims.email === "string" ? claims.email : null };
});

export type OutletSummary = { id: string; name: string; currency: CurrencyCode };
export type BusinessSummary = {
  id: string;
  name: string;
  kind: "fnb" | "shop";
  role: Role;
  isDemo: boolean;
  outlets: OutletSummary[];
};

/** Businesses the user belongs to, with the outlets their role can access. RLS does the filtering. */
export async function listMyBusinesses(userId: string): Promise<BusinessSummary[]> {
  const supabase = await createClient();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("business_members")
    .select("role, businesses ( id, name, kind, is_demo, created_at, outlets ( id, name, currency ) )")
    .eq("user_id", userId);
  if (error) throw error;
  type Row = {
    role: string;
    businesses: {
      id: string;
      name: string;
      kind: string;
      is_demo?: boolean;
      created_at: string;
      outlets: { id: string; name: string; currency: string }[];
    } | null;
  };
  return ((data ?? []) as unknown as Row[])
    .filter((r) => r.businesses && isRole(r.role))
    .sort((a, b) => a.businesses!.created_at.localeCompare(b.businesses!.created_at))
    .map((r) => ({
      id: r.businesses!.id,
      name: r.businesses!.name,
      kind: r.businesses!.kind === "shop" ? "shop" : "fnb",
      role: r.role as Role,
      isDemo: !!r.businesses!.is_demo,
      outlets: r.businesses!.outlets
        .map((o) => ({ id: o.id, name: o.name, currency: isCurrencyCode(o.currency) ? o.currency : "MYR" }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    }));
}
