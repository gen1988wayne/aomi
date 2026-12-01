-- Rate limits: only the server can count hits; the limit holds per key and window.

-- Customers and staff can't call it or read the counters
set role anon;
\set ON_ERROR_STOP 0
select public.rate_limit_hit('k', 5, 60);
select * from public.rate_limits;
\set ON_ERROR_STOP 1
reset role;
set role authenticated;
\set ON_ERROR_STOP 0
select public.rate_limit_hit('k', 5, 60);
select * from public.rate_limits;
\set ON_ERROR_STOP 1
reset role;
do $$ begin
  assert not has_function_privilege('anon', 'public.rate_limit_hit(text, integer, integer)', 'execute'), 'anon cannot call';
  assert not has_function_privilege('authenticated', 'public.rate_limit_hit(text, integer, integer)', 'execute'), 'staff cannot call';
  assert not has_table_privilege('anon', 'public.rate_limits', 'select'), 'anon cannot read';
  assert not has_table_privilege('authenticated', 'public.rate_limits', 'select'), 'staff cannot read';
  assert (select count(*) from public.rate_limits) = 0, 'refused calls counted nothing';
end $$;

-- Server: 3 allowed, the 4th refused; another key has its own count
set role service_role;
do $$ begin
  assert public.rate_limit_hit('login:a', 3, 600), 'hit 1';
  assert public.rate_limit_hit('login:a', 3, 600), 'hit 2';
  assert public.rate_limit_hit('login:a', 3, 600), 'hit 3';
  assert not public.rate_limit_hit('login:a', 3, 600), 'hit 4 refused';
  assert not public.rate_limit_hit('login:a', 3, 600), 'still refused';
  assert public.rate_limit_hit('login:b', 3, 600), 'other key allowed';
end $$;
reset role;

-- After the window the count starts again
update public.rate_limits set window_start = now() - interval '11 minutes' where key = 'login:a';
set role service_role;
do $$ begin
  assert public.rate_limit_hit('login:a', 3, 600), 'new window allowed';
end $$;
reset role;
do $$ begin assert (select hits from public.rate_limits where key = 'login:a') = 1, 'count restarted'; end $$;

-- Bad arguments are refused
set role service_role;
\set ON_ERROR_STOP 0
select public.rate_limit_hit('', 3, 60);
select public.rate_limit_hit('x', 0, 60);
select public.rate_limit_hit('x', 3, 0);
select public.rate_limit_hit('x', 3, 90000);
\set ON_ERROR_STOP 1
reset role;
do $$ begin assert (select count(*) from public.rate_limits where key in ('', 'x')) = 0, 'bad calls counted nothing'; end $$;
