-- Menu times and promotions: valid days/hours only; owners write, cashiers read, other businesses see nothing.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'owner@test'),
  ('00000000-0000-0000-0000-00000000000b', 'other@test'),
  ('00000000-0000-0000-0000-00000000000c', 'cashier@test');
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.create_business('Leafy', 'Bangsar') as biz \gset
select id as outlet from public.outlets where business_id = :'biz' \gset
insert into public.business_members (business_id, user_id, role) values (:'biz', '00000000-0000-0000-0000-00000000000c', 'cashier');
insert into public.menu_categories (business_id, outlet_id, name) values (:'biz', :'outlet', 'Breakfast'), (:'biz', :'outlet', 'Drinks');
select id as breakfast from public.menu_categories where name = 'Breakfast' \gset
select id as drinks from public.menu_categories where name = 'Drinks' \gset
-- Breakfast 07:00–11:00 every day; night menu across midnight is fine
update public.menu_categories set available_from = '07:00', available_to = '11:00' where id = :'breakfast';
-- Bad: only one time, same start and end, day 7
\set ON_ERROR_STOP 0
update public.menu_categories set available_from = '07:00', available_to = null where id = :'drinks';
update public.menu_categories set available_from = '09:00', available_to = '09:00' where id = :'drinks';
update public.menu_categories set available_days = '{1,7}' where id = :'drinks';
\set ON_ERROR_STOP 1
insert into public.promotions (business_id, outlet_id, name, percent_off_bp, category_ids, days, start_time, end_time)
values (:'biz', :'outlet', 'Happy hour', 2000, array[:'drinks']::uuid[], '{1,2,3,4,5}', '15:00', '17:00');
insert into public.promotions (business_id, outlet_id, name, percent_off_bp, start_time, end_time)
values (:'biz', :'outlet', 'Late night', 1000, '22:00', '02:00');
\set ON_ERROR_STOP 0
insert into public.promotions (business_id, outlet_id, name, percent_off_bp, start_time, end_time) values (:'biz', :'outlet', 'Free', 10000, '10:00', '11:00');
insert into public.promotions (business_id, outlet_id, name, percent_off_bp, start_time, end_time) values (:'biz', :'outlet', 'Zero', 2000, '10:00', '10:00');
\set ON_ERROR_STOP 1
-- Cashier reads but can't add; other business sees nothing
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
\set ON_ERROR_STOP 0
insert into public.promotions (business_id, outlet_id, name, percent_off_bp, start_time, end_time) values (:'biz', :'outlet', 'Sneaky', 5000, '10:00', '11:00');
\set ON_ERROR_STOP 1
do $$ begin assert (select count(*) from public.promotions) = 2, 'cashier sees 2 promotions'; end $$;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
do $$ begin assert (select count(*) from public.promotions) = 0, 'other business sees nothing'; end $$;
reset role;
do $$ begin
  assert (select available_from from public.menu_categories where name = 'Breakfast') = '07:00', 'breakfast hours saved';
  assert (select available_from is null and available_days is null from public.menu_categories where name = 'Drinks'), 'bad hours refused';
end $$;
