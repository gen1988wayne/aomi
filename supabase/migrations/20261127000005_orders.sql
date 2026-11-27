-- Orders and order lines (shared by QR ordering, kitchen and cashier).
-- Lines snapshot name, options and price at order time, so later menu edits
-- never change a placed order. Orders are created only by create_order(),
-- called from the server after it has priced every line.

create type public.order_status as enum ('new', 'preparing', 'ready', 'served');

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  table_id uuid references public.dining_tables (id) on delete set null,
  -- Where the bill lives: a table label ("3", "Patio 1") or a counter name ("Takeaway 12").
  table_label text not null check (char_length(table_label) between 1 and 40),
  order_no text not null,
  source text not null check (source in ('qr', 'pos')),
  customer_name text check (char_length(customer_name) <= 40),
  -- Random id kept in the customer's browser; lets them see their own order status.
  customer_session uuid,
  status public.order_status not null default 'new',
  subtotal integer not null check (subtotal >= 0),
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  status_changed_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancel_reason text check (char_length(cancel_reason) <= 80),
  cancel_note text check (char_length(cancel_note) <= 200),
  cancelled_by uuid references auth.users (id)
);
create index orders_outlet_open_idx on public.orders (outlet_id, created_at desc);
create index orders_session_idx on public.orders (customer_session) where customer_session is not null;

create table public.order_lines (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  item_id uuid references public.menu_items (id) on delete set null,
  position integer not null,
  name text not null,
  name_ms text not null default '',
  name_zh text not null default '',
  -- [{group, choice, price}] as chosen
  options jsonb not null default '[]',
  note text not null default '' check (char_length(note) <= 120),
  unit_price integer not null check (unit_price >= 0),
  qty integer not null check (qty between 1 and 50),
  unique (order_id, position)
);
create index order_lines_order_idx on public.order_lines (order_id);

-- Per-outlet, per-day counters for order numbers (Q001, C001) and, later, receipts.
create table public.daily_counters (
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  day date not null,
  kind text not null,
  last integer not null default 0,
  primary key (outlet_id, day, kind)
);
alter table public.daily_counters enable row level security;
revoke all on public.daily_counters from anon, authenticated;

create function public.next_daily_number(p_outlet uuid, p_kind text) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_day date;
  v_n integer;
begin
  select (now() at time zone o.timezone)::date into v_day from public.outlets o where o.id = p_outlet;
  insert into public.daily_counters (outlet_id, day, kind, last) values (p_outlet, v_day, p_kind, 1)
  on conflict (outlet_id, day, kind) do update set last = public.daily_counters.last + 1
  returning last into v_n;
  return v_n;
end $$;
revoke execute on function public.next_daily_number(uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- create_order: server-only (service role). The caller has already validated
-- and priced lines; this re-checks that every item belongs to the outlet and
-- is not sold out, applies spam limits, numbers the order and inserts it.
-- p_lines: [{itemId, qty, unitPrice, options:[{group,choice,price}], note}]
-- ---------------------------------------------------------------------------
create function public.create_order(
  p_outlet uuid,
  p_table uuid,
  p_table_label text,
  p_source text,
  p_customer_name text,
  p_session uuid,
  p_created_by uuid,
  p_lines jsonb
) returns table (order_id uuid, order_no text)
language plpgsql security definer set search_path = '' as $$
declare
  v_business uuid;
  v_label text := p_table_label;
  v_line jsonb;
  v_item record;
  v_pos integer := 0;
  v_sub integer := 0;
  v_id uuid;
  v_no text;
begin
  select business_id into v_business from public.outlets where id = p_outlet;
  if v_business is null then raise exception 'Unknown outlet' using errcode = 'P0001'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 30 then
    raise exception 'Order must have 1 to 30 lines' using errcode = 'P0001', hint = 'lines';
  end if;
  if p_table is not null then
    select label into v_label from public.dining_tables where id = p_table and outlet_id = p_outlet;
    if v_label is null then raise exception 'Unknown table' using errcode = 'P0001'; end if;
  end if;
  if v_label is null or char_length(btrim(v_label)) = 0 then
    raise exception 'Missing table' using errcode = 'P0001';
  end if;
  -- Spam guard for public QR orders: 10 orders per table per 10 minutes.
  if p_source = 'qr' and (
    select count(*) from public.orders
    where outlet_id = p_outlet and table_id = p_table and created_at > now() - interval '10 minutes'
  ) >= 10 then
    raise exception 'Too many orders' using errcode = 'P0001', hint = 'rate';
  end if;

  insert into public.orders (business_id, outlet_id, table_id, table_label, order_no, source, customer_name, customer_session, subtotal, created_by)
  values (
    v_business, p_outlet, p_table, btrim(v_label),
    (case when p_source = 'qr' then 'Q' else 'C' end) || lpad(public.next_daily_number(p_outlet, 'order')::text, 3, '0'),
    p_source, nullif(btrim(coalesce(p_customer_name, '')), ''), p_session, 0, p_created_by
  )
  returning id, orders.order_no into v_id, v_no;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    select id, name, name_ms, name_zh, sold_out into v_item
      from public.menu_items where id = (v_line ->> 'itemId')::uuid and outlet_id = p_outlet;
    if v_item.id is null then
      raise exception 'Item not on this menu' using errcode = 'P0001', hint = 'item';
    end if;
    if v_item.sold_out then
      raise exception 'Item sold out' using errcode = 'P0001', hint = 'soldout:' || v_item.id;
    end if;
    v_pos := v_pos + 1;
    insert into public.order_lines (order_id, business_id, outlet_id, item_id, position, name, name_ms, name_zh, options, note, unit_price, qty)
    values (
      v_id, v_business, p_outlet, v_item.id, v_pos, v_item.name, v_item.name_ms, v_item.name_zh,
      coalesce(v_line -> 'options', '[]'), left(coalesce(v_line ->> 'note', ''), 120),
      (v_line ->> 'unitPrice')::integer, (v_line ->> 'qty')::integer
    );
    v_sub := v_sub + (v_line ->> 'unitPrice')::integer * (v_line ->> 'qty')::integer;
  end loop;

  update public.orders set subtotal = v_sub where id = v_id;
  return query select v_id, v_no;
end $$;
revoke execute on function public.create_order(uuid, uuid, text, text, text, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.create_order(uuid, uuid, text, text, text, uuid, uuid, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- RLS: outlet staff read orders and lines. Changes go through functions
-- (status moves, cancel, payment) added with the kitchen and cashier.
-- ---------------------------------------------------------------------------
alter table public.orders enable row level security;
alter table public.order_lines enable row level security;
create policy orders_select on public.orders for select to authenticated
  using (public.can_access_outlet(business_id, outlet_id));
create policy order_lines_select on public.order_lines for select to authenticated
  using (public.can_access_outlet(business_id, outlet_id));
revoke all on public.orders, public.order_lines from anon;
grant select on public.orders, public.order_lines to authenticated;
