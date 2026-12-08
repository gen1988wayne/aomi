-- AOMI update: Counter — shift in/out and cash in/out with staff PIN (safe to run again).
-- Paste into Supabase → SQL Editor → New query → Run.

-- Counter: shifts belong to a staff member. Shift in / shift out / cash in /
-- cash out are confirmed with that person's PIN (PINs are unique per
-- business, so the PIN says who it is). Wrong PINs count toward the usual
-- lockout (5 per 10 minutes on this login).

alter table public.shifts
  add column if not exists staff_id uuid references auth.users (id) on delete set null,
  add column if not exists closed_staff_id uuid references auth.users (id) on delete set null;
alter table public.cash_movements
  add column if not exists staff_id uuid references auth.users (id) on delete set null;

-- The team member whose PIN this is (owner / manager / cashier / waiter with access to the outlet), or null.
create or replace function public.staff_for_pin(p_business uuid, p_outlet uuid, p_pin text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_staff uuid;
begin
  if (select count(*) from public.pin_attempts
      where business_id = p_business and user_id = auth.uid() and not ok and at > now() - interval '10 minutes') >= 5 then
    raise exception 'Too many wrong PINs' using errcode = 'P0001', hint = 'pinLocked';
  end if;
  if coalesce(p_pin, '') ~ '^[0-9]{4,6}$' then
    select m.user_id into v_staff from public.business_members m
    where m.business_id = p_business and m.pin_hash is not null and m.pin_hash = public.pin_digest(m.pin_salt, p_pin)
      and m.role in ('owner', 'manager', 'cashier', 'waiter')
      and (m.outlet_ids is null or p_outlet = any (m.outlet_ids))
    limit 1;
  end if;
  insert into public.pin_attempts (business_id, user_id, ok) values (p_business, auth.uid(), v_staff is not null);
  return v_staff;
end $$;
revoke execute on function public.staff_for_pin(uuid, uuid, text) from public, anon, authenticated;

-- Shift in: PIN + counted opening cash. {shiftId} or {error: 'pinWrong'}.
create or replace function public.shift_in(p_outlet uuid, p_opening_cash integer, p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_business uuid;
  v_staff uuid;
  v_id uuid;
begin
  select business_id into v_business from public.outlets where id = p_outlet;
  if v_business is null then raise exception 'Unknown outlet' using errcode = 'P0001'; end if;
  perform public.require_cashier(v_business, p_outlet);
  if exists (select 1 from public.shifts where outlet_id = p_outlet and closed_at is null) then
    raise exception 'A shift is already open' using errcode = 'P0001', hint = 'shiftOpen';
  end if;
  v_staff := public.staff_for_pin(v_business, p_outlet, p_pin);
  if v_staff is null then return jsonb_build_object('error', 'pinWrong'); end if;
  v_id := public.open_shift(p_outlet, p_opening_cash);
  update public.shifts set staff_id = v_staff where id = v_id;
  return jsonb_build_object('shiftId', v_id);
end $$;

-- Cash in / out: amount, remark and PIN. null = done, else an error code.
create or replace function public.cash_move(p_shift uuid, p_kind text, p_amount integer, p_reason text, p_pin text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  s record;
  v_staff uuid;
begin
  select * into s from public.shifts where id = p_shift;
  if s.id is null then raise exception 'Unknown shift' using errcode = 'P0001'; end if;
  perform public.require_cashier(s.business_id, s.outlet_id);
  if s.closed_at is not null then raise exception 'Shift is closed' using errcode = 'P0001', hint = 'shiftClosed'; end if;
  if p_kind not in ('in', 'out') or p_amount is null or p_amount < 1 then raise exception 'Bad amount' using errcode = 'P0001', hint = 'amount'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) = 0 then raise exception 'Remark required' using errcode = 'P0001', hint = 'reason'; end if;
  v_staff := public.staff_for_pin(s.business_id, s.outlet_id, p_pin);
  if v_staff is null then return 'pinWrong'; end if;
  insert into public.cash_movements (shift_id, business_id, outlet_id, kind, amount, reason, created_by, staff_id)
  values (p_shift, s.business_id, s.outlet_id, p_kind, p_amount, left(btrim(p_reason), 120), auth.uid(), v_staff);
  return null;
end $$;

-- Shift out: PIN + counted cash. The shift summary, or {error: 'pinWrong'}.
create or replace function public.shift_out(p_shift uuid, p_counted integer, p_note text, p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s record;
  v_staff uuid;
begin
  select * into s from public.shifts where id = p_shift;
  if s.id is null then raise exception 'Unknown shift' using errcode = 'P0001'; end if;
  perform public.require_cashier(s.business_id, s.outlet_id);
  if s.closed_at is not null then raise exception 'Shift is closed' using errcode = 'P0001', hint = 'shiftClosed'; end if;
  v_staff := public.staff_for_pin(s.business_id, s.outlet_id, p_pin);
  if v_staff is null then return jsonb_build_object('error', 'pinWrong'); end if;
  perform public.close_shift(p_shift, p_counted, coalesce(p_note, ''));
  update public.shifts set closed_staff_id = v_staff where id = p_shift;
  return public.shift_summary(p_shift);
end $$;

do $$
declare f text;
begin
  foreach f in array array['shift_in(uuid, integer, text)', 'cash_move(uuid, text, integer, text, text)', 'shift_out(uuid, integer, text, text)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
