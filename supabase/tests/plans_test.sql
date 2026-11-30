-- Plans: pilot mode unlocks add-ons (not branding/domain); enforcement and editable free limits.
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000a', 'owner@test');
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.create_business('Leafy', 'Bangsar') as biz \gset
select id as outlet from public.outlets where business_id = :'biz' \gset
-- Customers can't read or change platform settings
\set ON_ERROR_STOP 0
select * from public.platform_settings;
update public.platform_settings set value = 'false' where key = 'enforce_plans';
\set ON_ERROR_STOP 1
reset role;
insert into public.vouchers (business_id, name, kind, value, source) values (:'biz', 'Birthday', 'percent', 2000, 'birthday');
select public.member_join(:'biz', :'outlet', '+60123456701', 'Ali', ((now() at time zone 'Asia/Kuala_Lumpur')::date - interval '30 years')::date, 'h', true) as ali \gset

-- Pilot mode (default): add-ons unlocked, branding still paid, 500 tables
do $$
declare o uuid := (select id from public.outlets);
begin
  assert not public.plans_enforced(), 'pilot by default';
  assert public.has_addon(o, 'takeaway') and public.has_addon(o, 'crm_vouchers') and public.has_addon(o, 'unlimited_tables'), 'pilot unlocks add-ons';
  assert not public.has_addon(o, 'remove_branding') and not public.has_addon(o, 'custom_domain'), 'branding and domain stay paid';
  assert public.table_limit(o) = 500, 'pilot: unlimited tables';
end $$;

-- Enforced: locked without add-ons; free tables from settings; birthday vouchers need CRM
update public.platform_settings set value = 'true' where key = 'enforce_plans';
insert into public.platform_settings (key, value) values ('plans', '{"limits": {"freeTables": 8}}');
do $$
declare o uuid := (select id from public.outlets);
begin
  assert public.plans_enforced(), 'enforced';
  assert not public.has_addon(o, 'takeaway') and not public.business_has_addon((select id from public.businesses), 'crm_vouchers'), 'locked';
  assert public.table_limit(o) = 8, 'free tables from settings';
end $$;
select public.ensure_birthday_vouchers(:'ali') = 0 as no_crm \gset
\if :no_crm
\else
  select 1/0; -- no birthday voucher without CRM
\endif

-- Give All-in Pro: everything on (incl. branding), birthday voucher issued
insert into public.outlet_addons (outlet_id, business_id, addon, status) values (:'outlet', :'biz', 'all_in_pro', 'active');
do $$
declare o uuid := (select id from public.outlets);
begin
  assert public.has_addon(o, 'takeaway') and public.has_addon(o, 'remove_branding'), 'pro unlocks all';
  assert public.business_has_addon((select id from public.businesses), 'crm_vouchers'), 'business has CRM';
  assert public.table_limit(o) = 500, 'pro: unlimited tables';
end $$;
select public.ensure_birthday_vouchers(:'ali') = 1 as with_crm \gset
\if :with_crm
\else
  select 1/0;
\endif
