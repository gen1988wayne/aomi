"use server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createBusinessSchema } from "@/modules/tenancy/schemas";
import { isDemoEmail } from "@/modules/demo/account";
import { isCrewOnlyEmail } from "@/modules/admin/roles";
import { presetFeatures, SERVICE_STYLES, type ServiceStyle } from "@/modules/features/presets";
import { allowRate } from "@/modules/security/rate-limit";
import { isLikelyBot } from "@/modules/security/bot-check";
import { currencyOr, DEFAULT_TAX_NAME, type CurrencyCode } from "@/modules/money";

export type OnboardingState = { error?: string };

/** Payment buttons a new outlet starts with, by currency (Malaysia keeps the built-in TNG / GrabPay / DuitNow). */
const local = (names: string[]) => names.map((name) => ({ id: `c-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`, on: true, custom: true, name }));
const START_METHODS: Partial<Record<CurrencyCode, object[]>> = {
  THB: [{ id: "cash", on: true, cash: true }, { id: "card", on: true }, ...local(["PromptPay", "TrueMoney", "Bank transfer"])],
  IDR: [{ id: "cash", on: true, cash: true }, { id: "card", on: true }, ...local(["QRIS", "GoPay", "OVO", "ShopeePay", "Bank transfer"])],
  VND: [{ id: "cash", on: true, cash: true }, { id: "card", on: true }, ...local(["MoMo", "ZaloPay", "VNPay QR", "Bank transfer"])],
  USD: [{ id: "cash", on: true, cash: true }, { id: "card", on: true }],
};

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
  if (typeof businessId === "string") {
    const features = (SERVICE_STYLES as readonly string[]).includes(style) ? { features: presetFeatures(style as ServiceStyle) } : {};
    // The usual tax name for the currency's country (VAT in Thailand / Vietnam, PB1 in Indonesia).
    const cur = currencyOr(parsed.data.currency);
    await supabase.from("outlets").update({ ...features, tax_name: DEFAULT_TAX_NAME[cur] }).eq("business_id", businessId);
    if (START_METHODS[cur]) {
      const { data: outlet } = await supabase.from("outlets").select("id").eq("business_id", businessId).limit(1).maybeSingle();
      if (outlet) await supabase.rpc("set_payment_methods", { p_outlet: outlet.id, p_methods: START_METHODS[cur] });
    }
  }
  redirect("/portal");
}
