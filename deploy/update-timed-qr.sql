-- AOMI update: timed table QR codes (print a QR that works for hours, a day, or until paid).
-- Paste into Supabase → SQL Editor → New query → Run (once).

-- Timed table QR codes: staff print a QR for a table that works for a few
-- hours, a day, or until the bill is paid. Printing a new one ends the
-- table's previous timed QR. The outlet can also switch the permanent table
-- QR codes off (features.permanentQr = false) so only fresh prints work.

create table public.table_passes (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  table_id uuid not null references public.dining_tables (id) on delete cascade,
  token text not null unique default public.new_qr_token(),
  expires_at timestamptz not null,
  -- Also ends once the table's bill is paid (and nothing ordered since is unpaid).
  until_paid boolean not null default false,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  ended_at timestamptz
);
create index table_passes_table_idx on public.table_passes (table_id, created_at desc);
alter table public.table_passes enable row level security;
revoke all on public.table_passes from anon;
grant select on public.table_passes to authenticated;
create policy table_passes_select on public.table_passes for select to authenticated
  using (public.can_access_outlet(business_id, outlet_id));

-- Is this pass still good? (ended, past its time, or its bill was paid)
create function public.table_pass_expired(p public.table_passes) returns boolean
language sql stable security definer set search_path = '' as $$
  select p.ended_at is not null
    or p.expires_at <= now()
    or (p.until_paid
        and exists (
          select 1 from public.bills b join public.dining_tables t on t.id = p.table_id
          where b.outlet_id = p.outlet_id and b.table_label = t.label and b.voided_at is null and b.paid_at > p.created_at)
        and not exists (
          select 1 from public.order_lines l join public.orders o on o.id = l.order_id
          where o.table_id = p.table_id and o.cancelled_at is null and l.bill_id is null and o.created_at > p.created_at));
$$;

-- Staff print a timed QR (1–48 hours; "until paid" also ends at payment). Ends the table's earlier timed QR.
create function public.create_table_pass(p_table uuid, p_hours integer, p_until_paid boolean default false)
returns table (token text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  t record;
begin
  select * into t from public.dining_tables where id = p_table;
  if t.id is null then raise exception 'Unknown table' using errcode = 'P0001'; end if;
  perform public.require_cashier(t.business_id, t.outlet_id);
  if p_hours is null or p_hours < 1 or p_hours > 48 then raise exception 'Bad duration' using errcode = 'P0001', hint = 'hours'; end if;
  update public.table_passes set ended_at = now() where table_id = p_table and ended_at is null;
  return query
    insert into public.table_passes (business_id, outlet_id, table_id, expires_at, until_paid)
    values (t.business_id, t.outlet_id, p_table, now() + make_interval(hours => p_hours), coalesce(p_until_paid, false))
    returning table_passes.token, table_passes.expires_at;
end $$;
grant execute on function public.create_table_pass(uuid, integer, boolean) to authenticated;

-- "End now": the table's timed QR stops working.
create function public.end_table_passes(p_table uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  t record;
  n integer;
begin
  select * into t from public.dining_tables where id = p_table;
  if t.id is null then raise exception 'Unknown table' using errcode = 'P0001'; end if;
  perform public.require_cashier(t.business_id, t.outlet_id);
  update public.table_passes set ended_at = now() where table_id = p_table and ended_at is null;
  get diagnostics n = row_count;
  return n;
end $$;
grant execute on function public.end_table_passes(uuid) to authenticated;

-- Customer link → table (server only). expired = the QR no longer takes orders.
create function public.resolve_table_token(p_token text)
returns table (table_id uuid, outlet_id uuid, label text, timed boolean, expires_at timestamptz, until_paid boolean, expired boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  return query
    select t.id, t.outlet_id, t.label, false, null::timestamptz, false,
           coalesce((o.features ->> 'permanentQr')::boolean, true) = false
    from public.dining_tables t join public.outlets o on o.id = t.outlet_id
    where t.qr_token = p_token;
  if found then return; end if;
  return query
    select t.id, t.outlet_id, t.label, true, p.expires_at, p.until_paid, public.table_pass_expired(p)
    from public.table_passes p join public.dining_tables t on t.id = p.table_id
    where p.token = p_token;
end $$;
revoke execute on function public.resolve_table_token(text) from public, anon, authenticated;
grant execute on function public.resolve_table_token(text) to service_role;
revoke execute on function public.table_pass_expired(public.table_passes) from public, anon;
