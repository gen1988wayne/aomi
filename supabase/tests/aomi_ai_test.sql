-- AOMI AI question log: limit per business per day, no access for app users.
begin;
create or replace function pg_temp.ok(c boolean, m text) returns void language plpgsql as $$
begin if not c then raise exception 'FAILED: %', m; end if; raise notice 'ok  %', m; end $$;

insert into auth.users (id, email) values
  ('a1000000-0000-0000-0000-000000000001', 'ai-owner@test.invalid');
insert into public.businesses (id, name, created_by) values ('a1000000-0000-0000-0000-0000000000b1', 'AI Cafe', 'a1000000-0000-0000-0000-000000000001');
insert into public.outlets (id, business_id, name) values ('a1000000-0000-0000-0000-0000000000c1', 'a1000000-0000-0000-0000-0000000000b1', 'Main');

select pg_temp.ok((public.ai_take_question('a1000000-0000-0000-0000-0000000000c1', 'a1000000-0000-0000-0000-000000000001', 'how to print?', 'menu', 2) ->> 'ok')::boolean, 'first question logged');
select pg_temp.ok((public.ai_take_question('a1000000-0000-0000-0000-0000000000c1', null, 'second', '', 2) ->> 'used')::int = 2, 'second question: used = 2');
select pg_temp.ok((public.ai_take_question('a1000000-0000-0000-0000-0000000000c1', null, 'third', '', 2) ->> 'error') = 'limit', 'third over the limit is refused');
select pg_temp.ok((select count(*) from public.ai_questions where business_id = 'a1000000-0000-0000-0000-0000000000b1') = 2, 'only two rows stored');
select pg_temp.ok((public.ai_take_question(gen_random_uuid(), null, 'x', '', 5) ->> 'error') = 'outlet', 'unknown outlet refused');
select pg_temp.ok(not has_function_privilege('authenticated', 'public.ai_take_question(uuid, uuid, text, text, integer)', 'execute'), 'app users cannot call it');
select pg_temp.ok(not has_table_privilege('authenticated', 'public.ai_questions', 'select'), 'app users cannot read the log');
rollback;
