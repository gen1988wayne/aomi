-- Staff confirm new QR orders (Settings → Features, off by default).
--
-- A table's QR link never changes, so someone who scanned it once (or has a
-- photo of it) could keep ordering from home. With this switched on, the FIRST
-- order from a phone at a table waits on the cashier screen; staff Accept it
-- (it goes to the kitchen as a normal QR order) or Reject it. While that phone
-- has unpaid items on the table, its next orders go straight to the kitchen.
-- After the bill is paid, the next order from that phone waits again.
--
-- Waiting orders live in their own table, so kitchen screens, bills and
-- reports only ever see accepted orders.

create table public.qr_pending (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  table_id uuid not null references public.dining_tables (id) on delete cascade,
  table_label text not null,
  customer_session uuid not null,
  lines jsonb not null,
  subtotal integer not null check (subtotal >= 0),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references auth.users (id),
  rejected boolean not null default false,
  order_id uuid references public.orders (id) on delete set null
);
create index qr_pending_waiting_idx on public.qr_pending (outlet_id, created_at) where decided_at is null;
create index qr_pending_session_idx on public.qr_pending (table_id, customer_session, created_at);

alter table public.qr_pending enable row level security;
revoke all on public.qr_pending from anon, authenticated;
grant select on public.qr_pending to authenticated;
-- Staff of the outlet see its waiting orders. All writes go through the functions below.
create policy qr_pending_staff_read on public.qr_pending for select to authenticated
  using (public.can_access_outlet(business_id, outlet_id));

-- Does this phone's order have to wait for staff? (Server, for the QR page.)
create function public.qr_order_needs_ok(p_outlet uuid, p_table uuid, p_session uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select features ->> 'confirmQr' = 'true' from public.outlets where id = p_outlet), false)
    and not exists (
      select 1 from public.orders o join public.order_lines l on l.order_id = o.id
      where o.outlet_id = p_outlet and o.table_id = p_table and o.customer_session = p_session
        and o.cancelled_at is null and l.bill_id is null
        and o.created_at > now() - interval '12 hours'
    )
$$;

-- Park a priced QR order for staff. Same spam guard as orders (10 per table
-- per 10 minutes, waiting and placed together) and at most 3 waiting per phone.
create function public.hold_qr_order(p_outlet uuid, p_table uuid, p_session uuid, p_lines jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_business uuid;
  v_label text;
  v_id uuid;
begin
  select business_id into v_business from public.outlets where id = p_outlet;
  select label into v_label from public.dining_tables where id = p_table and outlet_id = p_outlet;
  if v_business is null or v_label is null then raise exception 'Unknown table' using errcode = 'P0001'; end if;
  if p_session is null then raise exception 'Missing session' using errcode = 'P0001'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 30 then
    raise exception 'Order must have 1 to 30 lines' using errcode = 'P0001', hint = 'lines';
  end if;
  if (select count(*) from public.qr_pending where table_id = p_table and created_at > now() - interval '10 minutes')
     + (select count(*) from public.orders where table_id = p_table and created_at > now() - interval '10 minutes') >= 10
     or (select count(*) from public.qr_pending where table_id = p_table and customer_session = p_session and decided_at is null) >= 3 then
    raise exception 'Too many orders' using errcode = 'P0001', hint = 'rate';
  end if;
  insert into public.qr_pending (business_id, outlet_id, table_id, table_label, customer_session, lines, subtotal)
  values (
    v_business, p_outlet, p_table, v_label, p_session, p_lines,
    (select coalesce(sum((l ->> 'unitPrice')::integer * (l ->> 'qty')::integer), 0) from jsonb_array_elements(p_lines) l)
  )
  returning id into v_id;
  return v_id;
end $$;

-- Staff accept: the order goes to the kitchen (checked against the menu again,
-- so a dish that sold out meanwhile is refused). Returns the order number.
create function public.accept_qr_order(p_pending uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  p record;
  v_order uuid;
  v_no text;
begin
  select * into p from public.qr_pending where id = p_pending for update;
  if p.id is null then raise exception 'Not found' using errcode = 'P0001', hint = 'state'; end if;
  perform public.require_cashier(p.business_id, p.outlet_id);
  if p.decided_at is not null then raise exception 'Already decided' using errcode = 'P0001', hint = 'state'; end if;
  select c.order_id, c.order_no into v_order, v_no
    from public.create_order(p.outlet_id, p.table_id, null, 'qr', null, p.customer_session, auth.uid(), p.lines) c;
  update public.qr_pending set decided_at = now(), decided_by = auth.uid(), order_id = v_order where id = p.id;
  return v_no;
end $$;

-- Staff reject: the customer's page shows it wasn't accepted.
create function public.reject_qr_order(p_pending uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  p record;
begin
  select * into p from public.qr_pending where id = p_pending for update;
  if p.id is null then raise exception 'Not found' using errcode = 'P0001', hint = 'state'; end if;
  perform public.require_cashier(p.business_id, p.outlet_id);
  if p.decided_at is not null then raise exception 'Already decided' using errcode = 'P0001', hint = 'state'; end if;
  update public.qr_pending set decided_at = now(), decided_by = auth.uid(), rejected = true where id = p.id;
end $$;

revoke execute on function public.qr_order_needs_ok(uuid, uuid, uuid) from public, anon, authenticated;
revoke execute on function public.hold_qr_order(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.qr_order_needs_ok(uuid, uuid, uuid) to service_role;
grant execute on function public.hold_qr_order(uuid, uuid, uuid, jsonb) to service_role;
revoke execute on function public.accept_qr_order(uuid) from public, anon;
revoke execute on function public.reject_qr_order(uuid) from public, anon;
grant execute on function public.accept_qr_order(uuid) to authenticated;
grant execute on function public.reject_qr_order(uuid) to authenticated;
