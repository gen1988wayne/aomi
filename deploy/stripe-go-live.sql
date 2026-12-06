-- Stripe go-live: one-time cleanup of TEST-mode billing data.
-- Run ONCE in the Supabase SQL Editor, AFTER the live Stripe keys are in Vercel.
-- Test subscriptions and test customers don't exist in live mode; removing them
-- lets every café start its real free trial the first time it subscribes.
-- Add-ons given by AOMI Crew (source = 'admin', e.g. the demo café) are kept.
with gone as (
  delete from public.outlet_addons
  where stripe_subscription_id is not null and source = 'billing'
  returning outlet_id
), cleared as (
  update public.businesses set stripe_customer_id = null
  where stripe_customer_id is not null
  returning id
)
select (select count(*) from gone) as test_subscriptions_removed,
       (select count(*) from cleared) as test_customers_cleared;
