import type Stripe from "stripe";
import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getStripe, syncSubscription } from "@/modules/payments/stripe";

/**
 * Stripe → AOMI: subscriptions started, renewed, failed or cancelled. The
 * signature proves it came from Stripe; each event is handled once.
 */
/** The subscription as our Stripe library reads it (falls back to the event's copy, e.g. in tests). */
async function fresh(stripe: Stripe, sub: Stripe.Subscription): Promise<Stripe.Subscription> {
  try {
    return await stripe.subscriptions.retrieve(sub.id);
  } catch {
    return sub;
  }
}

export async function POST(req: NextRequest) {
  const stripe = getStripe();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  const db = createAdminClient();
  if (!stripe || !secret || !db) return NextResponse.json({ error: "not configured" }, { status: 503 });
  const body = await req.text();
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(body, req.headers.get("stripe-signature") ?? "", secret);
  } catch {
    return NextResponse.json({ error: "bad signature" }, { status: 400 });
  }
  // A live key only trusts live events (test-mode events never change real plans).
  if (process.env.STRIPE_SECRET_KEY?.startsWith("sk_live_") && !event.livemode) return NextResponse.json({ received: true, ignored: "test event" });
  // Seen before? Stripe retries; answer OK without doing it twice.
  const { error: dup } = await db.from("billing_events").insert({ id: event.id, type: event.type });
  if (dup) return NextResponse.json({ received: true, duplicate: true });
  try {
    switch (event.type) {
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted":
      case "customer.subscription.trial_will_end":
        // Read the subscription back from Stripe, so the event's API version never matters.
        await syncSubscription(await fresh(stripe, event.data.object as Stripe.Subscription));
        break;
      case "checkout.session.completed": {
        const s = event.data.object;
        if (s.mode === "subscription" && s.subscription) {
          const id = typeof s.subscription === "string" ? s.subscription : s.subscription.id;
          await syncSubscription(await stripe.subscriptions.retrieve(id));
        }
        break;
      }
      case "invoice.paid":
      case "invoice.payment_failed": {
        const inv = event.data.object as Stripe.Invoice & { parent?: { subscription_details?: { subscription?: string | Stripe.Subscription } } };
        const ref = inv.parent?.subscription_details?.subscription;
        const id = typeof ref === "string" ? ref : ref?.id;
        if (id) await syncSubscription(await stripe.subscriptions.retrieve(id));
        break;
      }
    }
  } catch (e) {
    // Let Stripe retry later: forget this delivery.
    await db.from("billing_events").delete().eq("id", event.id);
    console.error("stripe webhook", event.type, e);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
  return NextResponse.json({ received: true });
}
