"use server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createBusinessSchema } from "@/modules/tenancy/schemas";
import { isDemoEmail } from "@/modules/demo/account";
import { isCrewOnlyEmail } from "@/modules/admin/roles";
import { presetFeatures, SERVICE_STYLES, type ServiceStyle } from "@/modules/features/presets";
import { allowRate } from "@/modules/security/rate-limit";
import { isLikelyBot } from "@/modules/security/bot-check";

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
  const email = typeof who?.claims?.email === "string" ? who.claims.email : null;
  // Neither can AOMI crew logins (they manage cafés from /crew, they don't run one).
  if (isDemoEmail(email) || isCrewOnlyEmail(email)) return { error: "generic" };
  const userId = typeof who?.claims?.sub === "string" ? who.claims.sub : null;
  if (!userId) return { error: "generic" };
  if (await isLikelyBot()) return { error: "robot" };
  if (!(await allowRate("createBusinessUser", userId))) return { error: "tooMany" };
  const { data: businessId, error } = await supabase.rpc("create_business", {
    p_name: parsed.data.name,
    p_outlet_name: parsed.data.outletName,
    p_currency: parsed.data.currency,
    p_locale: parsed.data.locale,
  });
  if (error) return { error: "generic" };
  // "How do you serve customers?" sets the first outlet's feature switches (changeable in Settings → Features).
  const style = String(formData.get("style") ?? "");
  if ((SERVICE_STYLES as readonly string[]).includes(style) && typeof businessId === "string") {
    await supabase.from("outlets").update({ features: presetFeatures(style as ServiceStyle) }).eq("business_id", businessId);
  }
  redirect("/portal");
}
