"use server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createBusinessSchema } from "@/modules/tenancy/schemas";
import { isDemoEmail } from "@/modules/demo/account";
import { allowRate } from "@/modules/security/rate-limit";

export type OnboardingState = { error?: string };

export async function createBusiness(_prev: OnboardingState, formData: FormData): Promise<OnboardingState> {
  const parsed = createBusinessSchema.safeParse({
    name: formData.get("name"),
    outletName: formData.get("outletName") ?? "",
    currency: formData.get("currency") ?? undefined,
    locale: formData.get("locale") ?? undefined,
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const supabase = await createClient();
  if (!supabase) return { error: "generic" };
  // The shared demo login can't create businesses.
  const { data: who } = await supabase.auth.getClaims();
  if (isDemoEmail(typeof who?.claims?.email === "string" ? who.claims.email : null)) return { error: "generic" };
  const userId = typeof who?.claims?.sub === "string" ? who.claims.sub : null;
  if (!userId) return { error: "generic" };
  if (!(await allowRate("createBusinessUser", userId))) return { error: "tooMany" };
  const { error } = await supabase.rpc("create_business", {
    p_name: parsed.data.name,
    p_outlet_name: parsed.data.outletName,
    p_currency: parsed.data.currency,
    p_locale: parsed.data.locale,
  });
  if (error) return { error: "generic" };
  redirect("/app");
}
