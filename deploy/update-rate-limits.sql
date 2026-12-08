-- AOMI update: Rate limits (blocks password/PIN guessing, fake sign-ups and order spam).
-- Paste into Supabase → SQL Editor → New query → Run (once). Run the earlier update files first if you haven't.

-- ===== 20261226000037_rate_limits.sql =====
-- Rate limits for public entry points (owner login/sign-up, member login/join,
-- QR orders, pickup uploads, demo). One counter row per key and time window.
-- Keys are hashed by the app (no phone numbers, emails or IPs stored).
-- Only the server (service role) can call it; customers and staff cannot.

create table public.rate_limits (
  key text primary key check (char_length(key) <= 200),
  window_start timestamptz not null,
  hits integer not null
);
alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from anon, authenticated;

-- Counts one hit for p_key. Returns true while the key is within p_limit hits
-- per p_window_seconds (fixed window), false once it is over.
create function public.rate_limit_hit(p_key text, p_limit integer, p_window_seconds integer) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_hits integer;
  v_expired timestamptz := now() - make_interval(secs => p_window_seconds);
begin
  if p_key is null or char_length(p_key) not between 1 and 200 or p_limit < 1 or p_window_seconds not between 1 and 86400 then
    raise exception 'Bad rate limit' using errcode = 'P0001';
  end if;
  insert into public.rate_limits as r (key, window_start, hits) values (p_key, now(), 1)
  on conflict (key) do update set
    window_start = case when r.window_start <= v_expired then now() else r.window_start end,
    hits = case when r.window_start <= v_expired then 1 else r.hits + 1 end
  returning hits into v_hits;
  -- Now and then, clear counters older than the longest window (1 day).
  if random() < 0.01 then
    delete from public.rate_limits where window_start < now() - interval '1 day';
  end if;
  return v_hits <= p_limit;
end $$;

revoke execute on function public.rate_limit_hit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.rate_limit_hit(text, integer, integer) to service_role;
