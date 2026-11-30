-- Birthday list: owners/managers only, consent required to message, voucher issued once.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'owner@test'),
  ('00000000-0000-0000-0000-00000000000b', 'other@test'),
  ('00000000-0000-0000-0000-00000000000c', 'cashier@test');
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
grant execute on all functions in schema pg_temp to authenticated, anon, service_role;

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.create_business('Leafy', 'Bangsar') as biz \gset
select id as outlet from public.outlets where business_id = :'biz' \gset
insert into public.business_members (business_id, user_id, role) values (:'biz', '00000000-0000-0000-0000-00000000000c', 'cashier');
insert into public.vouchers (business_id, name, kind, value, source) values (:'biz', 'Birthday 20%', 'percent', 2000, 'birthday');
reset role;

select extract(month from now() at time zone 'Asia/Kuala_Lumpur')::int as this_month \gset
select (now() at time zone 'Asia/Kuala_Lumpur')::date as today \gset
select public.member_join(:'biz', :'outlet', '+60123456701', 'Ali', (:'today'::date - interval '30 years')::date, 'h', true) as ali \gset
select public.member_join(:'biz', :'outlet', '+60123456702', 'Bee', (:'today'::date - interval '25 years')::date, 'h', false) as bee \gset
select public.member_join(:'biz', :'outlet', '+60123456703', 'Chan', null, 'h', true) as chan \gset

-- Cashier and other businesses can't list birthdays
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
\set ON_ERROR_STOP 0
select * from public.birthday_members(:'biz', :this_month);
select public.mark_birthday_sent(:'ali');
\set ON_ERROR_STOP 1
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
\set ON_ERROR_STOP 0
select * from public.birthday_members(:'biz', :this_month);
\set ON_ERROR_STOP 1

-- Owner: Ali and Bee this month (Chan has no birthday)
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select count(*) = 2 as two from public.birthday_members(:'biz', :this_month) \gset
\if :two
\else
  select 1/0;
\endif
-- Bee didn't agree to messages
\set ON_ERROR_STOP 0
select public.mark_birthday_sent(:'bee');
\set ON_ERROR_STOP 1
-- Ali: greeted, voucher issued once
select public.mark_birthday_sent(:'ali') as n1 \gset
select public.mark_birthday_sent(:'ali') as n2 \gset
select :n1 = 1 and :n2 = 0 as once \gset
\if :once
\else
  select 1/0;
\endif
select sent_this_year and voucher_this_year as ali_ok from public.birthday_members(:'biz', :this_month) where name = 'Ali' \gset
select not sent_this_year as bee_ok from public.birthday_members(:'biz', :this_month) where name = 'Bee' \gset
\if :ali_ok
\else
  select 1/0;
\endif
\if :bee_ok
\else
  select 1/0;
\endif
-- Owner can save the greeting text
insert into public.loyalty_settings (business_id, birthday_message) values (:'biz', 'Happy birthday {name}!')
on conflict (business_id) do update set birthday_message = excluded.birthday_message;
reset role;
do $$ begin assert (select birthday_message from public.loyalty_settings) = 'Happy birthday {name}!', 'message saved'; end $$;
