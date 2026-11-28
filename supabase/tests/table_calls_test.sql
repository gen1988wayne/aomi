-- Table calls: one waiting call per kind, staff mark done, tenants isolated.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'owner@test'),
  ('00000000-0000-0000-0000-00000000000b', 'other@test'),
  ('00000000-0000-0000-0000-00000000000e', 'kitchen@test');
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
grant execute on all functions in schema pg_temp to authenticated, anon, service_role;

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.create_business('Leafy', 'Bangsar') as biz \gset
select id as outlet from public.outlets where business_id = :'biz' \gset
insert into public.business_members (business_id, user_id, role) values (:'biz', '00000000-0000-0000-0000-00000000000e', 'kitchen');
select id as t1 from public.dining_tables where label = '1' \gset
-- Signed-in users can't create calls directly (only the server can)
\set ON_ERROR_STOP 0
select public.call_table(:'t1', 'waiter');
\set ON_ERROR_STOP 1
reset role;

set role anon;
\set ON_ERROR_STOP 0
select public.call_table(:'t1', 'waiter');
\set ON_ERROR_STOP 1
reset role;

set role service_role;
select public.call_table(:'t1', 'waiter') as c1 \gset
select public.call_table(:'t1', 'waiter') as c1again \gset
select public.call_table(:'t1', 'bill') as c2 \gset
\set ON_ERROR_STOP 0
select public.call_table(:'t1', 'dance');
\set ON_ERROR_STOP 1
reset role;

select :'c1' = :'c1again' as same_call \gset
\if :same_call
\else
  select 1/0; -- second tap made a new call
\endif

-- Other business sees nothing and can't finish it; kitchen role can't finish it
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
do $$ begin assert (select count(*) from public.table_calls) = 0, 'other business sees no calls'; end $$;
\set ON_ERROR_STOP 0
select public.finish_table_call(:'c1');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
select public.finish_table_call(:'c1');
\set ON_ERROR_STOP 1
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
do $$ begin assert (select count(*) from public.table_calls where done_at is null) = 2, 'owner sees both waiting calls'; end $$;
select public.finish_table_call(:'c1');
select public.finish_table_call(:'c1');
reset role;

-- After done, a new tap makes a new call
set role service_role;
select public.call_table(:'t1', 'waiter') as c3 \gset
reset role;
select :'c3' <> :'c1' as new_call \gset
\if :new_call
\else
  select 1/0; -- finished call was reused
\endif
do $$ begin
  assert (select count(*) from public.table_calls) = 3, 'three calls in total';
  assert (select count(*) from public.table_calls where done_at is not null and done_by = '00000000-0000-0000-0000-00000000000a') = 1, 'done by owner';
  assert (select table_label from public.table_calls limit 1) = '1', 'label stored';
end $$;

-- Rate limit: 20 calls per table per hour
do $$
declare t uuid := (select id from public.dining_tables where label = '2');
begin
  for i in 1..20 loop
    update public.table_calls set done_at = now() where table_id = t and done_at is null;
    perform public.call_table(t, 'waiter');
  end loop;
  update public.table_calls set done_at = now() where table_id = t and done_at is null;
  begin
    perform public.call_table(t, 'waiter');
    raise exception 'rate limit missing';
  exception when others then
    if sqlerrm = 'rate limit missing' then raise; end if;
  end;
end $$;
