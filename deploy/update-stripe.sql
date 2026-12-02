-- AOMI update: Stripe subscriptions (Plan & add-ons).
-- Paste into Supabase → SQL Editor → New query → Run (once).

-- AOMI subscriptions through Stripe (owners pay AOMI for All-in Pro and
-- add-ons). Stripe Checkout takes the card; Stripe's webhook tells the server
-- (service role) about trials, renewals, failed payments and cancellations,
-- which become outlet_addons rows. Pay-at-table stays a separate gateway.

alter table public.businesses add column stripe_customer_id text unique;

alter table public.outlet_addons
  add column stripe_subscription_id text unique,
  add column cancel_at_period_end boolean not null default false;

-- Each Stripe event is handled once (Stripe may send it again).
create table public.billing_events (
  id text primary key,
  type text not null,
  received_at timestamptz not null default now()
);
alter table public.billing_events enable row level security;
revoke all on public.billing_events from anon, authenticated;
