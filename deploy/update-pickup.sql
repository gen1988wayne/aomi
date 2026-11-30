-- AOMI update: Self pickup for members (pay by e-wallet QR + screenshot, cashier accepts).
-- Paste into Supabase → SQL Editor → New query → Run (once).

-- ===== 20261207000018_pickup.sql =====
-- Self pickup for members.
-- A member orders from the pickup link, pays the cafe's own e-wallet QR (e.g.
-- Touch 'n Go) and uploads the payment screenshot. The request waits in
-- pickup_orders (the kitchen and the table grid never see it) until the
-- cashier checks the screenshot: Accept turns it into a real order (to the
-- kitchen) and a paid bill (points for the member); Reject gives a reason.

create table public.pickup_settings (
  outlet_id uuid primary key references public.outlets (id) on delete cascade,
  business_id uuid not null references public.businesses (id) on delete cascade,
  enabled boolean not null default false,
  -- Picture of the cafe's payment QR (public media bucket).
  pay_qr_path text,
  -- e.g. "Touch 'n Go · Leafy Lane Sdn Bhd"
  pay_note text not null default '' check (char_length(pay_note) <= 120),
  updated_at timestamptz not null default now()
);

create table public.pickup_orders (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  member_id uuid not null references public.members (id) on delete cascade,
  pickup_no text not null,
  customer_name text not null,
  customer_phone text not null,
  -- [{itemId, qty, unitPrice, options, note, name, name_ms, name_zh}] priced by the server
  lines jsonb not null check (jsonb_typeof(lines) = 'array'),
  subtotal integer not null check (subtotal >= 0),
  total integer not null check (total >= 0),
  currency text not null,
  pickup_at text not null default 'asap' check (pickup_at in ('asap', '15', '30', '45', '60')),
  note text not null default '' check (char_length(note) <= 120),
  receipt_path text,
  status text not null default 'waiting' check (status in ('waiting', 'checking', 'accepted', 'rejected', 'cancelled')),
  reject_reason text check (char_length(reject_reason) <= 120),
  order_id uuid references public.orders (id) on delete set null,
  bill_id uuid references public.bills (id) on delete set null,
  created_at timestamptz not null default now(),
  receipt_at timestamptz,
  decided_at timestamptz,
  decided_by uuid references auth.users (id)
);
create index pickup_orders_outlet_idx on public.pickup_orders (outlet_id, created_at desc);
create index pickup_orders_member_idx on public.pickup_orders (member_id, created_at desc);

alter table public.pickup_settings enable row level security;
alter table public.pickup_orders enable row level security;
create policy pickup_settings_select on public.pickup_settings for select to authenticated
  using (public.can_access_outlet(business_id, outlet_id));
create policy pickup_settings_insert on public.pickup_settings for insert to authenticated
  with check (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id)
    and exists (select 1 from public.outlets o where o.id = outlet_id and o.business_id = pickup_settings.business_id));
create policy pickup_settings_update on public.pickup_settings for update to authenticated
  using (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id))
  with check (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id));
create policy pickup_orders_select on public.pickup_orders for select to authenticated
  using (public.can_access_outlet(business_id, outlet_id));
revoke all on public.pickup_settings, public.pickup_orders from anon;
grant select, insert, update on public.pickup_settings to authenticated;
grant select on public.pickup_orders to authenticated;

-- Payment screenshots: private. Paths <business_id>/<outlet_id>/<file>; the
-- server uploads them for the customer, outlet staff may view them.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pickup-receipts', 'pickup-receipts', false, 3145728, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create function public.can_view_outlet_file(p_path text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  parts text[] := string_to_array(p_path, '/');
  uuid_re constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if array_length(parts, 1) <> 3 or parts[1] !~ uuid_re or parts[2] !~ uuid_re then return false; end if;
  return public.can_access_outlet(parts[1]::uuid, parts[2]::uuid);
end $$;
create policy pickup_receipts_select on storage.objects for select to authenticated
  using (bucket_id = 'pickup-receipts' and public.can_view_outlet_file(name));

-- ---------------------------------------------------------------------------
-- Customer side (server only, service role). The server has checked the
-- member's signed session and priced the lines from the menu.
-- p_lines: [{itemId, qty, unitPrice, options, note}]
-- ---------------------------------------------------------------------------
create function public.place_pickup(p_outlet uuid, p_member uuid, p_lines jsonb, p_pickup_at text, p_note text)
returns table (pickup_id uuid, pickup_no text, total integer)
language plpgsql security definer set search_path = '' as $$
declare
  o record;
  m record;
  v_line jsonb;
  v_item record;
  v_lines jsonb := '[]';
  v_sub integer := 0;
  v_tot public.bill_totals;
  v_id uuid;
  v_no text;
begin
  select * into o from public.outlets where id = p_outlet;
  if o.id is null then raise exception 'Unknown outlet' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.pickup_settings s where s.outlet_id = p_outlet and s.enabled and s.pay_qr_path is not null) then
    raise exception 'Pickup is off' using errcode = 'P0001', hint = 'off';
  end if;
  select * into m from public.members where id = p_member and business_id = o.business_id;
  if m.id is null then raise exception 'Unknown member' using errcode = 'P0001', hint = 'member'; end if;
  if (select count(*) from public.pickup_orders p where p.member_id = p_member and p.status in ('waiting', 'checking')) >= 3 then
    raise exception 'Too many open pickups' using errcode = 'P0001', hint = 'tooMany';
  end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 30 then
    raise exception 'Order must have 1 to 30 lines' using errcode = 'P0001', hint = 'lines';
  end if;
  for v_line in select * from jsonb_array_elements(p_lines) loop
    select id, name, name_ms, name_zh, sold_out into v_item
      from public.menu_items where id = (v_line ->> 'itemId')::uuid and outlet_id = p_outlet;
    if v_item.id is null then raise exception 'Item not on this menu' using errcode = 'P0001', hint = 'item'; end if;
    if v_item.sold_out then raise exception 'Item sold out' using errcode = 'P0001', hint = 'soldout:' || v_item.id; end if;
    if (v_line ->> 'qty')::integer not between 1 and 50 or (v_line ->> 'unitPrice')::integer < 0 then
      raise exception 'Bad line' using errcode = 'P0001', hint = 'lines';
    end if;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'itemId', v_item.id, 'qty', (v_line ->> 'qty')::integer, 'unitPrice', (v_line ->> 'unitPrice')::integer,
      'options', coalesce(v_line -> 'options', '[]'), 'note', left(coalesce(v_line ->> 'note', ''), 120),
      'name', v_item.name, 'name_ms', v_item.name_ms, 'name_zh', v_item.name_zh));
    v_sub := v_sub + (v_line ->> 'unitPrice')::integer * (v_line ->> 'qty')::integer;
  end loop;
  -- Paid by e-wallet: no cash rounding. Same sums as the bill made on accept.
  v_tot := public.calc_totals(v_sub, o.service_charge_bp, o.sst_bp, o.cash_rounding, o.currency, false);
  v_no := 'P' || lpad(public.next_daily_number(p_outlet, 'pickup')::text, 3, '0');
  insert into public.pickup_orders (business_id, outlet_id, member_id, pickup_no, customer_name, customer_phone, lines, subtotal, total, currency, pickup_at, note)
  values (o.business_id, p_outlet, p_member, v_no, m.name, m.phone, v_lines, v_sub, v_tot.total, o.currency,
    case when p_pickup_at in ('asap', '15', '30', '45', '60') then p_pickup_at else 'asap' end, left(coalesce(btrim(p_note), ''), 120))
  returning id into v_id;
  return query select v_id, v_no, v_tot.total;
end $$;

-- Attach (or replace) the payment screenshot. Returns the replaced file's path, if any.
create function public.attach_pickup_receipt(p_pickup uuid, p_member uuid, p_path text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  p record;
begin
  select * into p from public.pickup_orders where id = p_pickup and member_id = p_member for update;
  if p.id is null then raise exception 'Unknown pickup' using errcode = 'P0001', hint = 'notFound'; end if;
  if p.status not in ('waiting', 'checking') then raise exception 'Already decided' using errcode = 'P0001', hint = 'decided'; end if;
  if p_path is null or p_path not like p.business_id || '/' || p.outlet_id || '/%' then
    raise exception 'Bad path' using errcode = 'P0001', hint = 'invalid';
  end if;
  update public.pickup_orders set receipt_path = p_path, receipt_at = now(), status = 'checking' where id = p_pickup;
  return p.receipt_path;
end $$;

create function public.cancel_pickup(p_pickup uuid, p_member uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.pickup_orders set status = 'cancelled', decided_at = now()
  where id = p_pickup and member_id = p_member and status in ('waiting', 'checking');
  if not found then raise exception 'Cannot cancel' using errcode = 'P0001', hint = 'decided'; end if;
end $$;

-- ---------------------------------------------------------------------------
-- Cashier side (staff who take payments).
-- ---------------------------------------------------------------------------

-- Payment checked: send to the kitchen and record the paid bill. Returns the bill id.
create function public.accept_pickup(p_pickup uuid, p_method text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  p record;
  v_label text;
  v_order uuid;
  v_bill uuid;
begin
  select * into p from public.pickup_orders where id = p_pickup for update;
  if p.id is null then raise exception 'Unknown pickup' using errcode = 'P0001', hint = 'notFound'; end if;
  perform public.require_cashier(p.business_id, p.outlet_id);
  if p.status = 'accepted' then return p.bill_id; end if;
  if p.status not in ('waiting', 'checking') then raise exception 'Already decided' using errcode = 'P0001', hint = 'decided'; end if;
  if exists (select 1 from jsonb_array_elements(coalesce((select payment_methods from public.outlets where id = p.outlet_id), '[]')) m
             where m ->> 'id' = p_method and coalesce((m ->> 'cash')::boolean, false)) then
    raise exception 'Use an e-wallet or card method' using errcode = 'P0001', hint = 'method';
  end if;
  v_label := 'Pickup ' || p.pickup_no;
  select c.order_id into v_order
  from public.create_order(p.outlet_id, null, v_label, 'pos', p.customer_name, null, auth.uid(), p.lines) c;
  v_bill := public.pay_bill_member(gen_random_uuid(), p.outlet_id, v_label, null, false, p_method, null, p.member_id, null);
  update public.pickup_orders set status = 'accepted', order_id = v_order, bill_id = v_bill, decided_at = now(), decided_by = auth.uid()
  where id = p_pickup;
  return v_bill;
end $$;

create function public.reject_pickup(p_pickup uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  p record;
begin
  select * into p from public.pickup_orders where id = p_pickup for update;
  if p.id is null then raise exception 'Unknown pickup' using errcode = 'P0001', hint = 'notFound'; end if;
  perform public.require_cashier(p.business_id, p.outlet_id);
  if p.status not in ('waiting', 'checking') then raise exception 'Already decided' using errcode = 'P0001', hint = 'decided'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) = 0 then raise exception 'Reason needed' using errcode = 'P0001', hint = 'reason'; end if;
  update public.pickup_orders set status = 'rejected', reject_reason = left(btrim(p_reason), 120), decided_at = now(), decided_by = auth.uid()
  where id = p_pickup;
end $$;

do $$
declare f text;
begin
  foreach f in array array['place_pickup(uuid, uuid, jsonb, text, text)', 'attach_pickup_receipt(uuid, uuid, text)', 'cancel_pickup(uuid, uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  foreach f in array array['accept_pickup(uuid, text)', 'reject_pickup(uuid, text)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
