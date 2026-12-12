-- Pop-ups: owner/manager manage them, staff can only read, strangers see none;
-- free plan limit on switched-on pop-ups when plans are enforced.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'owner@test'),
  ('00000000-0000-0000-0000-00000000000b', 'cashier@test'),
  ('00000000-0000-0000-0000-00000000000d', 'stranger@test');
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
create or replace function pg_temp.ok(c boolean, m text) returns void language plpgsql as $$
begin if not coalesce(c, false) then raise exception 'assert failed: %', m; end if; end $$;
create or replace function pg_temp.fails(q text) returns boolean language plpgsql as $$
begin execute q; return false; exception when others then return true; end $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.create_business('Heiya', 'Puchong') as biz \gset
select id as outlet from public.outlets limit 1 \gset
insert into public.business_members (business_id, user_id, role) values (:'biz', '00000000-0000-0000-0000-00000000000b', 'cashier');

-- Pilot mode (plans not enforced): any number switched on.
insert into public.popups (business_id, outlet_id, title) values (:'biz', :'outlet', 'New Matcha Latte');
insert into public.popups (business_id, outlet_id, title, action, link_url) values (:'biz', :'outlet', 'Follow us', 'link', 'https://instagram.com/heiya');
select pg_temp.ok((select count(*) from public.popups where active) = 2, 'pilot mode: two pop-ups on');
select pg_temp.ok(pg_temp.fails(format($q$insert into public.popups (business_id, outlet_id, title, action) values (%L, %L, 'x', 'item')$q$, :'biz', :'outlet')), 'item button needs an item');
select pg_temp.ok(pg_temp.fails(format($q$insert into public.popups (business_id, outlet_id, title, action, link_url) values (%L, %L, 'x', 'link', 'http://bad')$q$, :'biz', :'outlet')), 'links must be https');
select pg_temp.ok(pg_temp.fails(format($q$insert into public.popups (business_id, outlet_id, title, places) values (%L, %L, 'x', array['tv'])$q$, :'biz', :'outlet')), 'unknown place refused');
select pg_temp.ok(pg_temp.fails(format($q$insert into public.popups (business_id, outlet_id, title, start_time) values (%L, %L, 'x', '10:00')$q$, :'biz', :'outlet')), 'start time needs an end time');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.ok((select count(*) from public.popups) = 2, 'cashier can see pop-ups');
select pg_temp.ok(pg_temp.fails(format($q$insert into public.popups (business_id, outlet_id, title) values (%L, %L, 'cashier')$q$, :'biz', :'outlet')), 'cashier cannot add a pop-up');
update public.popups set active = false;
select pg_temp.ok((select count(*) from public.popups where active) = 2, 'cashier cannot switch pop-ups off');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select pg_temp.ok((select count(*) from public.popups) = 0, 'stranger sees no pop-ups');
select pg_temp.ok(pg_temp.fails(format($q$insert into public.popups (business_id, outlet_id, title) values (%L, %L, 'spam')$q$, :'biz', :'outlet')), 'stranger cannot add a pop-up');
reset role;
select pg_temp.ok(not has_table_privilege('anon', 'public.popups', 'select'), 'anon cannot read pop-ups');

-- Plans enforced: free plan keeps 1 switched on.
update public.platform_settings set value = 'true' where key = 'enforce_plans';
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.ok(public.popup_limit(:'outlet') = 1, 'free plan: 1 pop-up');
update public.popups set active = false where title = 'Follow us';
select pg_temp.ok(pg_temp.fails(format($q$update public.popups set active = true where outlet_id = %L and title = 'Follow us'$q$, :'outlet')), 'second pop-up cannot be switched on');
select pg_temp.ok(pg_temp.fails(format($q$insert into public.popups (business_id, outlet_id, title) values (%L, %L, 'Third')$q$, :'biz', :'outlet')), 'new pop-up cannot be added switched on');
insert into public.popups (business_id, outlet_id, title, active) values (:'biz', :'outlet', 'Draft', false);
update public.popups set title = 'New Matcha Latte!' where title = 'New Matcha Latte';
select pg_temp.ok((select count(*) from public.popups) = 3, 'drafts (off) and edits are fine');
reset role;
update public.platform_settings set value = jsonb_build_object('limits', jsonb_build_object('freeTables', 5, 'freePopups', 2)) where key = 'plans';
insert into public.platform_settings (key, value) select 'plans', jsonb_build_object('limits', jsonb_build_object('freeTables', 5, 'freePopups', 2))
  where not exists (select 1 from public.platform_settings where key = 'plans');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.ok(public.popup_limit(:'outlet') = 2, 'AOMI Crew can raise the free limit');
update public.popups set active = true where title = 'Follow us';
select pg_temp.ok((select count(*) from public.popups where active) = 2, 'second one on with a limit of 2');
reset role;
insert into public.outlet_addons (outlet_id, business_id, addon, status) values (:'outlet', :'biz', 'all_in_pro', 'active');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
update public.popups set active = true where title = 'Draft';
select pg_temp.ok((select count(*) from public.popups where active) = 3, 'All-in Pro: no limit');
reset role;
update public.popups set updated_at = '2026-01-01' where title = 'Draft';
update public.popups set sort = 9, active = false where title = 'Draft';
select pg_temp.ok((select updated_at = '2026-01-01' from public.popups where title = 'Draft'), 'reorder / off: same version');
update public.popups set title = 'Draft 2' where title = 'Draft';
select pg_temp.ok((select updated_at > '2026-01-02' from public.popups where title = 'Draft 2'), 'edit: new version');
reset role;

-- More languages (Thai / Indonesian / Vietnamese): name and pop-up columns, bulk import, screen language.
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.import_menu_items(:'outlet', '[{"category":"Coffee","name":"Latte","name_th":"ลาเต้","name_id":"Latte susu","name_vi":"Cà phê sữa","price":990}]'::jsonb);
select pg_temp.ok((select name_th = 'ลาเต้' and name_id = 'Latte susu' and name_vi = 'Cà phê sữa' from public.menu_items where name = 'Latte'), 'bulk import keeps Thai / Indonesian / Vietnamese names');
update public.menu_categories set name_th = 'กาแฟ' where name = 'Coffee';
select pg_temp.ok((select name_th = 'กาแฟ' from public.menu_categories where name = 'Coffee'), 'category Thai name');
update public.popups set title_th = 'ใหม่', body_vi = 'Mới' where title = 'Draft 2';
select pg_temp.ok((select title_th = 'ใหม่' and body_vi = 'Mới' from public.popups where title = 'Draft 2'), 'pop-up Thai / Vietnamese text');
select pg_temp.ok(pg_temp.fails(format($q$update public.menu_items set name_th = repeat('x', 81) where outlet_id = %L$q$, :'outlet')), 'Thai name max 80');
update public.profiles set locale = 'th' where id = '00000000-0000-0000-0000-00000000000a';
reset role;
select pg_temp.ok(pg_temp.fails($q$update public.profiles set locale = 'fr'$q$), 'unknown screen language refused');
