import "server-only";
import Stripe from "stripe";
import { createAdminClient } from "@/lib/supabase/admin";
import { addonFromStripe, isBillingProduct } from "./billing";

/** Stripe (AOMI subscriptions). Null until STRIPE_SECRET_KEY is set on the server. */
export function getStripe(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY;
  return key ? new Stripe(key) : null;
}

export const billingReady = () => !!process.env.STRIPE_SECRET_KEY;

/** Period end: trial end while trialing, else the subscription item's current period end. */
function periodEnd(sub: Stripe.Subscription): number | null {
  if (sub.status === "trialing" && sub.trial_end) return sub.trial_end;
  return sub.items.data[0]?.current_period_end ?? null;
}

/**
 * A subscription changed at Stripe: write the outlet's add-on row. The
 * subscription carries outlet_id / business_id / addon in its metadata
 * (set when AOMI created the checkout).
 */
export async function syncSubscription(sub: Stripe.Subscription): Promise<"ok" | "ignored"> {
  const db = createAdminClient();
  const { outlet_id: outletId, business_id: businessId, addon } = sub.metadata ?? {};
  if (!db || !outletId || !businessId || !isBillingProduct(addon)) return "ignored";
  // The outlet must really belong to that business.
  const { data: o } = await db.from("outlets").select("id").eq("id", outletId).eq("business_id", businessId).maybeSingle();
  if (!o) return "ignored";
  const row = addonFromStripe(sub.status, periodEnd(sub), sub.cancel_at_period_end);
  if (!row) return "ignored";
  const customer = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
  await db.from("businesses").update({ stripe_customer_id: customer }).eq("id", businessId).is("stripe_customer_id", null);
  const { error } = await db.from("outlet_addons").upsert(
    {
      outlet_id: outletId,
      business_id: businessId,
      addon,
      status: row.status,
      current_period_end: row.currentPeriodEnd,
      cancel_at_period_end: row.cancelAtPeriodEnd,
      stripe_subscription_id: sub.id,
      source: "billing",
      note: null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "outlet_id,addon" },
  );
  if (error) throw error;
  return "ok";
}
