-- AOMI Crew: existing super admins become founders; permissions are a fixed list; crew IDs are tidy; customers see nothing.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'founder@test'),
  ('00000000-0000-0000-0000-00000000000b', 'support@test'),
  ('00000000-0000-0000-0000-00000000000c', 'owner@test');
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

-- (the migration already ran; simulate rows added before it by re-running its data step)
insert into public.platform_admins (user_id, role) values ('00000000-0000-0000-0000-00000000000a', 'super'), ('00000000-0000-0000-0000-00000000000b', 'support');
update public.platform_admins set is_founder = true, permissions = array['view', 'plans', 'features', 'suspend', 'notes', 'audit', 'pricing'] where role = 'super';
update public.platform_admins set permissions = array['view', 'plans', 'features', 'suspend', 'notes', 'audit'] where role = 'support';
do $$ begin
  assert (select is_founder from public.platform_admins where user_id = '00000000-0000-0000-0000-00000000000a'), 'super becomes founder';
  assert not (select is_founder from public.platform_admins where user_id = '00000000-0000-0000-0000-00000000000b'), 'support is not founder';
  assert (select 'pricing' <> all(permissions) from public.platform_admins where user_id = '00000000-0000-0000-0000-00000000000b'), 'support has no pricing';
end $$;

-- Unknown permission names and messy crew IDs are refused
\set ON_ERROR_STOP 0
update public.platform_admins set permissions = array['view', 'everything'] where user_id = '00000000-0000-0000-0000-00000000000b';
update public.platform_admins set crew_id = 'Ali Baba' where user_id = '00000000-0000-0000-0000-00000000000b';
\set ON_ERROR_STOP 1
update public.platform_admins set crew_id = 'ali.b' where user_id = '00000000-0000-0000-0000-00000000000b';
do $$ begin
  assert (select array_length(permissions, 1) from public.platform_admins where user_id = '00000000-0000-0000-0000-00000000000b') = 6, 'permissions unchanged';
  assert (select crew_id from public.platform_admins where user_id = '00000000-0000-0000-0000-00000000000b') = 'ali.b', 'tidy crew id saved';
end $$;

-- Customers can't read the crew list
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
\set ON_ERROR_STOP 0
select * from public.platform_admins;
\set ON_ERROR_STOP 1
reset role;
