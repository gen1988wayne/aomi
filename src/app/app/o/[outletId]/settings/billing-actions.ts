"use server";
import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { portalFor } from "@/modules/accounts/portal-access";
import { billingPrice, isBillingProduct, type BillingInterval } from "@/modules/payments/billing";
import { billingCurrencyFor } from "@/config/pricing";
import { getStripe } from "@/modules/payments/stripe";
import { getPlans } from "@/modules/plans/server";
import { getCurrentUser } from "@/modules/tenancy/data";
import { getOutletContext } from "@/modules/tenancy/outlet";

export type BillingResult = { ok: true; url: string } | { ok: false; error: "notAllowed" | "notReady" | "notSold" | "already" | "demo" | "noCustomer" | "failed" };

/** Owner in the Backend Portal (Owner ID + PIN), not the shared demo café. */
async function ownerOnly(outletId: string) {
  const ctx = await getOutletContext(outletId);
  if (!(await portalFor(ctx.business.id, true))) return { error: "notAllowed" as const };
  if (ctx.business.isDemo) return { error: "demo" as const };
  const stripe = getStripe();
  const db = createAdminClient();
  if (!stripe || !db) return { error: "notReady" as const };
  const h = await headers();
  const origin = h.get("origin") ?? `https://${h.get("host")}`;
  return { ctx, stripe, db, origin };
}

/** The saved Stripe customer exists for this key (test and live mode have separate customers). */
async function customerExists(stripe: NonNullable<ReturnType<typeof getStripe>>, id: string): Promise<boolean> {
  try {
    const c = await stripe.customers.retrieve(id);
    return !("deleted" in c && c.deleted);
  } catch (e) {
    if ((e as { code?: string }).code === "resource_missing") return false;
    throw e;
  }
}

/** Stripe Checkout for All-in Pro (monthly / yearly) or a single add-on (monthly), with its free trial the first time. */
export async function startCheckout(outletId: string, product: string, interval: BillingInterval): Promise<BillingResult> {
  const g = await ownerOnly(outletId);
  if ("error" in g) return { ok: false, error: g.error! };
  if (!isBillingProduct(product) || (interval !== "month" && interval !== "year")) return { ok: false, error: "notSold" };
  const { ctx, stripe, db, origin } = g;
  const plans = await getPlans();
  const price = billingPrice(plans, product, interval, billingCurrencyFor(ctx.outlet.currency));
  if (!price) return { ok: false, error: "notSold" };
  const { data: rows } = await db.from("outlet_addons").select("addon, status, current_period_end, stripe_subscription_id").eq("outlet_id", outletId);
  const live = (rows ?? []).filter((r) => (r.status === "active" || r.status === "trialing") && (!r.current_period_end || r.current_period_end > new Date().toISOString()));
  if (live.some((r) => r.addon === product || (r.addon === "all_in_pro" && r.stripe_subscription_id))) return { ok: false, error: "already" };
  // The free trial is for the first time only.
  const triedBefore = (rows ?? []).some((r) => r.addon === product && r.stripe_subscription_id);
  try {
    const { data: biz } = await db.from("businesses").select("stripe_customer_id").eq("id", ctx.business.id).single();
    let customer = biz?.stripe_customer_id as string | null;
    // A customer saved while Stripe was in test mode doesn't exist in live mode (and the other way round): start a new one.
    if (customer && !(await customerExists(stripe, customer))) customer = null;
    if (!customer) {
      const user = await getCurrentUser();
      const c = await stripe.customers.create({ email: user?.email ?? undefined, name: ctx.business.name, metadata: { business_id: ctx.business.id } });
      customer = c.id;
      await db.from("businesses").update({ stripe_customer_id: customer }).eq("id", ctx.business.id);
    }
    const meta = { outlet_id: outletId, business_id: ctx.business.id, addon: product };
    const trial = !triedBefore && price.trialDays > 0 ? price.trialDays : undefined;
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer,
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: billingCurrencyFor(ctx.outlet.currency).toLowerCase(),
            unit_amount: price.amount,
            recurring: { interval },
            product_data: { name: `AOMI ${product === "all_in_pro" ? "All-in Pro" : product.replace(/_/g, " ")} · ${ctx.outlet.name}` },
          },
        },
      ],
      subscription_data: {
        metadata: meta,
        ...(trial ? { trial_period_days: trial, trial_settings: { end_behavior: { missing_payment_method: "cancel" as const } } } : {}),
      },
      ...(trial ? { payment_method_collection: "if_required" as const } : {}),
      metadata: meta,
      allow_promotion_codes: true,
      success_url: `${origin}/portal/o/${outletId}/settings?s=plan&billing=success`,
      cancel_url: `${origin}/portal/o/${outletId}/settings?s=plan&billing=cancel`,
    });
    return session.url ? { ok: true, url: session.url } : { ok: false, error: "failed" };
  } catch (e) {
    console.error("stripe checkout", e);
    return { ok: false, error: "failed" };
  }
}

/** Stripe's billing page: change card, invoices, cancel. */
export async function openBillingPortal(outletId: string): Promise<BillingResult> {
  const g = await ownerOnly(outletId);
  if ("error" in g) return { ok: false, error: g.error! };
  const { ctx, stripe, db, origin } = g;
  const { data: biz } = await db.from("businesses").select("stripe_customer_id").eq("id", ctx.business.id).single();
  if (!biz?.stripe_customer_id || !(await customerExists(stripe, biz.stripe_customer_id))) return { ok: false, error: "noCustomer" };
  try {
    const s = await stripe.billingPortal.sessions.create({ customer: biz.stripe_customer_id, return_url: `${origin}/portal/o/${outletId}/settings?s=plan` });
    return { ok: true, url: s.url };
  } catch (e) {
    console.error("stripe portal", e);
    return { ok: false, error: "failed" };
  }
}
