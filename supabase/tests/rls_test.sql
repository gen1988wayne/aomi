-- RLS and integrity tests for the foundation migration.
-- Users: alice owns "Leafy Lane", bob owns "Heiya", carol is alice's cashier
-- limited to one outlet, dave has no business.

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'alice@test'),
  ('00000000-0000-0000-0000-00000000000b', 'bob@test'),
  ('00000000-0000-0000-0000-00000000000c', 'carol@test'),
  ('00000000-0000-0000-0000-00000000000d', 'dave@test');

do $$ begin
  assert (select count(*) from public.profiles) = 4, 'profile created per user';
end $$;

create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false);
end $$;

grant execute on all functions in schema pg_temp to authenticated, anon;

-- Anonymous cannot create a business
set role anon;
select pg_temp.as_user(null);
do $$ begin
  begin
    perform public.create_business('Hack', 'x');
    raise exception 'anon should not create a business';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- Alice and Bob create businesses
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.create_business('Leafy Lane Cafe', 'Leafy Lane – Bangsar', 'MYR', 'en') as leafy \gset
insert into public.outlets (business_id, name) values (:'leafy', 'Leafy Lane – Damansara') returning id as leafy2 \gset
select id as leafy1 from public.outlets where business_id = :'leafy' and name like '%Bangsar' \gset

select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select public.create_business('Heiya Coffee House', '', 'USD', 'zh') as heiya \gset
select id as heiya1 from public.outlets \gset

-- Bob sees only his own business and outlet
do $$ begin
  assert (select count(*) from public.businesses) = 1, 'bob sees 1 business';
  assert (select name from public.businesses) = 'Heiya Coffee House', 'bob sees heiya';
  assert (select count(*) from public.outlets) = 1, 'bob sees 1 outlet';
  assert (select name from public.outlets) = 'Heiya Coffee House', 'empty outlet name falls back to business name';
  assert (select currency from public.outlets) = 'USD', 'currency set';
end $$;

-- Bob cannot write into Alice's business
update public.outlets set sst_bp = 1000 where business_id = :'leafy';
\set ON_ERROR_STOP 0
insert into public.outlets (business_id, name) values (:'leafy', 'Bob sneaks in');
insert into public.business_members (business_id, user_id, role) values (:'leafy', '00000000-0000-0000-0000-00000000000b', 'owner');
\set ON_ERROR_STOP 1
reset role;
do $$ begin
  assert (select count(*) from public.outlets where name = 'Bob sneaks in') = 0, 'bob cannot add outlet to leafy';
  assert (select count(*) from public.business_members where user_id = '00000000-0000-0000-0000-00000000000b') = 1, 'bob cannot join leafy';
  assert (select max(sst_bp) from public.outlets o join public.businesses b on b.id = o.business_id where b.name like 'Leafy%') = 0, 'bob cannot update leafy outlets';
end $$;

-- Alice adds Carol as cashier for the Damansara outlet only
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.business_members (business_id, user_id, role, outlet_ids)
  values (:'leafy', '00000000-0000-0000-0000-00000000000c', 'cashier', array[:'leafy2'::uuid]);
update public.outlets set sst_bp = 600, service_charge_bp = 1000 where id = :'leafy1';

-- Membership cannot reference another business's outlet
\set ON_ERROR_STOP 0
update public.business_members set outlet_ids = array[:'heiya1'::uuid]
  where user_id = '00000000-0000-0000-0000-00000000000c';
\set ON_ERROR_STOP 1
do $$ begin
  assert (select outlet_ids[1] from public.business_members where user_id = '00000000-0000-0000-0000-00000000000c')
    = (select id from public.outlets where name like '%Damansara'), 'foreign outlet rejected';
end $$;

-- Carol: sees Leafy business, only the Damansara outlet, cannot edit outlets or staff
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
do $$ begin
  assert (select count(*) from public.businesses) = 1, 'carol sees leafy';
  assert (select count(*) from public.outlets) = 1, 'carol sees one outlet';
  assert (select name from public.outlets) like '%Damansara', 'carol sees damansara';
  assert (select count(*) from public.business_members) = 2, 'carol sees staff list';
  assert (select count(*) from public.profiles) = 2, 'carol sees co-member profiles only';
end $$;
update public.outlets set receipt_footer = 'hacked';
update public.business_members set role = 'owner' where user_id = '00000000-0000-0000-0000-00000000000c';
update public.businesses set name = 'hacked';
reset role;
do $$ begin
  assert (select count(*) from public.outlets where receipt_footer = 'hacked') = 0, 'cashier cannot edit outlet';
  assert (select role from public.business_members where user_id = '00000000-0000-0000-0000-00000000000c') = 'cashier', 'cashier cannot promote self';
  assert (select count(*) from public.businesses where name = 'hacked') = 0, 'cashier cannot rename business';
end $$;

-- Dave sees nothing
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
do $$ begin
  assert (select count(*) from public.businesses) = 0, 'dave sees no businesses';
  assert (select count(*) from public.outlets) = 0, 'dave sees no outlets';
  assert (select count(*) from public.business_members) = 0, 'dave sees no members';
end $$;
reset role;

-- Last owner cannot be removed or demoted
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
do $$ begin
  begin
    delete from public.business_members where user_id = '00000000-0000-0000-0000-00000000000a';
    raise exception 'last owner was removed';
  exception when raise_exception then
    if sqlerrm <> 'A business must keep at least one owner' then raise; end if;
  end;
  begin
    update public.business_members set role = 'manager' where user_id = '00000000-0000-0000-0000-00000000000a';
    raise exception 'last owner was demoted';
  exception when raise_exception then
    if sqlerrm <> 'A business must keep at least one owner' then raise; end if;
  end;
end $$;

-- Owner can delete the whole business; cascades members and outlets
delete from public.businesses where id = :'leafy';
reset role;
do $$ begin
  assert (select count(*) from public.businesses where name like 'Leafy%') = 0, 'leafy deleted';
  assert (select count(*) from public.outlets where name like 'Leafy%') = 0, 'outlets cascaded';
  assert (select count(*) from public.business_members where user_id = '00000000-0000-0000-0000-00000000000c') = 0, 'members cascaded';
end $$;

-- Check constraints
do $$ begin
  begin
    update public.outlets set brand_color = 'red';
    raise exception 'bad colour accepted';
  exception when check_violation then null;
  end;
  begin
    update public.outlets set sst_bp = 20000;
    raise exception 'bad rate accepted';
  exception when check_violation then null;
  end;
end $$;

-- Column-level update rights (settings)
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000f1', 'owner2@test');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000f1');
select public.create_business('Nuan Nuan', 'KL') as nuan \gset
update public.outlets set sst_bp = 800, receipt_footer = 'Xie xie', voucher_paths = '{}' where business_id = :'nuan';
\set ON_ERROR_STOP 0
update public.outlets set currency = 'USD' where business_id = :'nuan';
update public.outlets set business_id = :'heiya' where business_id = :'nuan';
update public.businesses set created_by = '00000000-0000-0000-0000-00000000000b' where id = :'nuan';
\set ON_ERROR_STOP 1
update public.businesses set name = 'NUAN NUAN' where id = :'nuan';
reset role;
do $$ begin
  assert (select sst_bp || '|' || receipt_footer || '|' || currency from public.outlets o join public.businesses b on b.id = o.business_id where b.name = 'NUAN NUAN') = '800|Xie xie|MYR',
    'settings columns update; currency and business_id cannot';
  assert (select created_by from public.businesses where name = 'NUAN NUAN') = '00000000-0000-0000-0000-0000000000f1', 'created_by locked';
end $$;

-- Safety net: every table in public has row-level security switched on, and
-- visitors who aren't signed in (anon) can't write to any of them directly.
reset role;
do $$
declare t text;
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity loop
    raise exception 'Table public.% has no row-level security', t;
  end loop;
  for t in select distinct table_name from information_schema.role_table_grants
           where table_schema = 'public' and grantee = 'anon' and privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE') loop
    raise exception 'anon can write to public.%', t;
  end loop;
end $$;
