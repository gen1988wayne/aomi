-- Stripe billing: only the server writes billing rows; members can read their outlet's add-ons.
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000a', 'owner@test');
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
create or replace function pg_temp.ok(c boolean, m text) returns void language plpgsql as $$
begin if not coalesce(c, false) then raise exception 'assert failed: %', m; end if; end $$;
grant execute on all functions in schema pg_temp to authenticated, anon;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.create_business('Heiya', 'Puchong') as biz \gset
select id as outlet from public.outlets limit 1 \gset
\set ON_ERROR_STOP 0
insert into public.outlet_addons (outlet_id, business_id, addon, status, stripe_subscription_id) values (:'outlet', :'biz', 'all_in_pro', 'active', 'sub_fake');
insert into public.billing_events (id, type) values ('evt_1', 'x');
select * from public.billing_events;
\set ON_ERROR_STOP 1
reset role;
-- Server (service role / owner of tables) records a Stripe trial
insert into public.outlet_addons (outlet_id, business_id, addon, status, current_period_end, stripe_subscription_id, source)
values (:'outlet', :'biz', 'all_in_pro', 'trialing', now() + interval '30 days', 'sub_123', 'billing');
insert into public.billing_events (id, type) values ('evt_1', 'customer.subscription.created');
\set ON_ERROR_STOP 0
insert into public.billing_events (id, type) values ('evt_1', 'customer.subscription.created');
\set ON_ERROR_STOP 1
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.ok((select count(*) from public.outlet_addons where stripe_subscription_id = 'sub_123') = 1, 'owner reads the billing row');
select pg_temp.ok(public.has_addon(:'outlet', 'takeaway'), 'Pro trial unlocks add-ons');
reset role;
select pg_temp.ok((select count(*) from public.billing_events) = 1, 'each event stored once');
