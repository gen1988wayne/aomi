-- AOMI update: Shift close. Paste into Supabase → SQL Editor → New query → Run (once).
-- Shifts: opening cash, cash in/out during the shift, and the end-of-day
-- count. Expected cash = opening + cash sales + cash in - cash out, all in
-- minor units and computed here (never trusted from the browser).

create table public.shifts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  opened_by uuid references auth.users (id),
  opened_at timestamptz not null default now(),
  opening_cash integer not null check (opening_cash between 0 and 100000000),
  closed_by uuid references auth.users (id),
  closed_at timestamptz,
  -- Filled in at close; the figures the report shows from then on.
  cash_sales integer,
  cash_in integer,
  cash_out integer,
  expected_cash integer,
  counted_cash integer check (counted_cash is null or counted_cash between 0 and 100000000),
  close_note text check (char_length(close_note) <= 300)
);
-- At most one open shift per outlet.
create unique index shifts_one_open_idx on public.shifts (outlet_id) where closed_at is null;
create index shifts_outlet_idx on public.shifts (outlet_id, opened_at desc);

create table public.cash_movements (
  id uuid primary key default gen_random_uuid(),
  shift_id uuid not null references public.shifts (id) on delete cascade,
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  kind text not null check (kind in ('in', 'out')),
  amount integer not null check (amount between 1 and 100000000),
  reason text not null check (char_length(btrim(reason)) between 1 and 120),
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now()
);
create index cash_movements_shift_idx on public.cash_movements (shift_id);

alter table public.shifts enable row level security;
alter table public.cash_movements enable row level security;
create policy shifts_select on public.shifts for select to authenticated
  using (public.can_access_outlet(business_id, outlet_id));
create policy cash_movements_select on public.cash_movements for select to authenticated
  using (public.can_access_outlet(business_id, outlet_id));
revoke all on public.shifts, public.cash_movements from anon;
grant select on public.shifts, public.cash_movements to authenticated;

-- Live or final figures for one shift.
create function public.shift_summary(p_shift uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  s record;
  v_until timestamptz;
  v_cash_sales integer;
  v_in integer;
  v_out integer;
  v_methods jsonb;
  v_receipts integer;
  v_voids integer;
begin
  select * into s from public.shifts where id = p_shift;
  if s.id is null or not public.can_access_outlet(s.business_id, s.outlet_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  v_until := coalesce(s.closed_at, now());
  select coalesce(sum(total) filter (where is_cash), 0), count(*)
    into v_cash_sales, v_receipts
    from public.bills where outlet_id = s.outlet_id and voided_at is null and paid_at >= s.opened_at and paid_at <= v_until;
  select count(*) into v_voids from public.bills
    where outlet_id = s.outlet_id and voided_at is not null and voided_at >= s.opened_at and voided_at <= v_until;
  select coalesce(sum(amount) filter (where kind = 'in'), 0), coalesce(sum(amount) filter (where kind = 'out'), 0)
    into v_in, v_out from public.cash_movements where shift_id = p_shift;
  select coalesce(jsonb_agg(jsonb_build_object('methodId', method_id, 'methodName', method_name, 'total', t, 'count', c) order by t desc), '[]')
    into v_methods
    from (select method_id, max(method_name) as method_name, sum(total) as t, count(*) as c
          from public.bills where outlet_id = s.outlet_id and voided_at is null and paid_at >= s.opened_at and paid_at <= v_until
          group by method_id) m;
  return jsonb_build_object(
    'id', s.id,
    'openedAt', s.opened_at,
    'closedAt', s.closed_at,
    'openingCash', s.opening_cash,
    -- A closed shift reports what was recorded at close.
    'cashSales', coalesce(s.cash_sales, v_cash_sales),
    'cashIn', coalesce(s.cash_in, v_in),
    'cashOut', coalesce(s.cash_out, v_out),
    'expectedCash', coalesce(s.expected_cash, s.opening_cash + v_cash_sales + v_in - v_out),
    'countedCash', s.counted_cash,
    'difference', case when s.counted_cash is null then null else s.counted_cash - s.expected_cash end,
    'methods', v_methods,
    'receipts', v_receipts,
    'voids', v_voids,
    'closeNote', s.close_note
  );
end $$;

create function public.open_shift(p_outlet uuid, p_opening_cash integer) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_business uuid;
  v_id uuid;
begin
  select business_id into v_business from public.outlets where id = p_outlet;
  if v_business is null then raise exception 'Unknown outlet' using errcode = 'P0001'; end if;
  perform public.require_cashier(v_business, p_outlet);
  if p_opening_cash is null or p_opening_cash < 0 then raise exception 'Bad amount' using errcode = 'P0001', hint = 'amount'; end if;
  if exists (select 1 from public.shifts where outlet_id = p_outlet and closed_at is null) then
    raise exception 'A shift is already open' using errcode = 'P0001', hint = 'shiftOpen';
  end if;
  insert into public.shifts (business_id, outlet_id, opened_by, opening_cash) values (v_business, p_outlet, auth.uid(), p_opening_cash)
  returning id into v_id;
  return v_id;
end $$;

create function public.add_cash_movement(p_shift uuid, p_kind text, p_amount integer, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  s record;
begin
  select * into s from public.shifts where id = p_shift for update;
  if s.id is null then raise exception 'Unknown shift' using errcode = 'P0001'; end if;
  perform public.require_cashier(s.business_id, s.outlet_id);
  if s.closed_at is not null then raise exception 'Shift is closed' using errcode = 'P0001', hint = 'shiftClosed'; end if;
  if p_kind not in ('in', 'out') or p_amount is null or p_amount < 1 then raise exception 'Bad amount' using errcode = 'P0001', hint = 'amount'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) = 0 then raise exception 'Reason required' using errcode = 'P0001', hint = 'reason'; end if;
  insert into public.cash_movements (shift_id, business_id, outlet_id, kind, amount, reason, created_by)
  values (p_shift, s.business_id, s.outlet_id, p_kind, p_amount, left(btrim(p_reason), 120), auth.uid());
end $$;

create function public.close_shift(p_shift uuid, p_counted integer, p_note text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s record;
  v_sum jsonb;
begin
  select * into s from public.shifts where id = p_shift for update;
  if s.id is null then raise exception 'Unknown shift' using errcode = 'P0001'; end if;
  perform public.require_cashier(s.business_id, s.outlet_id);
  if s.closed_at is not null then raise exception 'Shift is closed' using errcode = 'P0001', hint = 'shiftClosed'; end if;
  if p_counted is null or p_counted < 0 then raise exception 'Bad amount' using errcode = 'P0001', hint = 'amount'; end if;
  -- Freeze the time first so the figures and the close time agree.
  update public.shifts set closed_at = now() where id = p_shift;
  v_sum := public.shift_summary(p_shift);
  update public.shifts set
    closed_by = auth.uid(),
    cash_sales = (v_sum ->> 'cashSales')::integer,
    cash_in = (v_sum ->> 'cashIn')::integer,
    cash_out = (v_sum ->> 'cashOut')::integer,
    expected_cash = (v_sum ->> 'expectedCash')::integer,
    counted_cash = p_counted,
    close_note = nullif(left(btrim(coalesce(p_note, '')), 300), '')
  where id = p_shift;
  return public.shift_summary(p_shift);
end $$;

do $$
declare f text;
begin
  foreach f in array array['shift_summary(uuid)', 'open_shift(uuid, integer)', 'add_cash_movement(uuid, text, integer, text)', 'close_shift(uuid, integer, text)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
