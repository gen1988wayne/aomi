-- AOMI update: AOMI AI question log + daily limit (safe to run again).
-- Paste into Supabase → SQL Editor → New query → Run.

-- AOMI AI: the owner help chat. Every question is logged (for the daily limit
-- per business and for AOMI Crew's "top questions"); only the server (service
-- role) writes and reads it.
create table if not exists public.ai_questions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid references public.outlets (id) on delete set null,
  user_id uuid references auth.users (id) on delete set null,
  question text not null check (char_length(question) between 1 and 1000),
  screen text not null default '',
  -- The answer said it couldn't help, or the owner tapped "Ask AOMI team".
  handoff boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists ai_questions_business_day_idx on public.ai_questions (business_id, created_at desc);
create index if not exists ai_questions_recent_idx on public.ai_questions (created_at desc);
alter table public.ai_questions enable row level security;
revoke all on public.ai_questions from anon, authenticated;

-- Log a question if the business is still under today's limit (outlet's local day).
create or replace function public.ai_take_question(p_outlet uuid, p_user uuid, p_question text, p_screen text, p_limit integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_business uuid;
  v_tz text;
  v_used integer;
  v_id uuid;
begin
  select o.business_id, o.timezone into v_business, v_tz from public.outlets o where o.id = p_outlet;
  if v_business is null then
    return jsonb_build_object('ok', false, 'error', 'outlet');
  end if;
  perform pg_advisory_xact_lock(hashtext('ai_questions:' || v_business::text));
  select count(*) into v_used from public.ai_questions q
  where q.business_id = v_business
    and (q.created_at at time zone coalesce(v_tz, 'Asia/Kuala_Lumpur'))::date = (now() at time zone coalesce(v_tz, 'Asia/Kuala_Lumpur'))::date;
  if v_used >= p_limit then
    return jsonb_build_object('ok', false, 'error', 'limit', 'used', v_used);
  end if;
  insert into public.ai_questions (business_id, outlet_id, user_id, question, screen)
  values (v_business, p_outlet, p_user, left(p_question, 1000), left(coalesce(p_screen, ''), 120))
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'used', v_used + 1);
end $$;
revoke execute on function public.ai_take_question(uuid, uuid, text, text, integer) from public, anon, authenticated;
