-- Media bucket policies.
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

-- owner uploads into own folder
insert into storage.objects (bucket_id, name) values ('media', :'biz' || '/' || :'outlet' || '/latte-1.webp');
\set ON_ERROR_STOP 0
-- bad paths
insert into storage.objects (bucket_id, name) values ('media', :'biz' || '/' || :'outlet' || '/../x.webp');
insert into storage.objects (bucket_id, name) values ('media', :'biz' || '/' || :'outlet' || '/x.svg');
insert into storage.objects (bucket_id, name) values ('media', :'biz' || '/x.webp');
\set ON_ERROR_STOP 1

-- cashier cannot upload or delete
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
\set ON_ERROR_STOP 0
insert into storage.objects (bucket_id, name) values ('media', :'biz' || '/' || :'outlet' || '/cashier.webp');
\set ON_ERROR_STOP 1
delete from storage.objects;

-- other business cannot write into Leafy's folder, nor a mismatched business/outlet pair
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select public.create_business('Heiya', '') as other \gset
\set ON_ERROR_STOP 0
insert into storage.objects (bucket_id, name) values ('media', :'biz' || '/' || :'outlet' || '/spam.webp');
insert into storage.objects (bucket_id, name) values ('media', :'other' || '/' || :'outlet' || '/spam.webp');
\set ON_ERROR_STOP 1
delete from storage.objects;
reset role;

do $$ begin
  assert (select count(*) from storage.objects) = 1, 'only the owner upload exists';
  assert (select name from storage.objects) like '%/latte-1.webp', 'owner file kept';
end $$;
