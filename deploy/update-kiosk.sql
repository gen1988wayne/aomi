-- AOMI update: self-order kiosk (safe to run again).
-- Paste into Supabase → SQL Editor → New query → Run.

-- Self-order kiosk: a tablet at the counter (paired by a secret link, no
-- staff login) where customers order on their own and pay at the counter.
-- Kiosk orders are numbered K001… and each becomes its own counter bill
-- ("K012 · Ali"), so the cashier takes payment and the kitchen and queue
-- display see them like any counter order.

create table if not exists public.kiosks (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  token text not null unique default public.new_qr_token(),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz
);
create index if not exists kiosks_outlet_idx on public.kiosks (outlet_id);
drop trigger if exists kiosks_tenant on public.kiosks;
create trigger kiosks_tenant before insert or update on public.kiosks
  for each row execute function public.check_menu_tenant();
alter table public.kiosks enable row level security;
drop policy if exists kiosks_select on public.kiosks;
create policy kiosks_select on public.kiosks for select to authenticated
  using (public.can_access_outlet(business_id, outlet_id));
drop policy if exists kiosks_write on public.kiosks;
create policy kiosks_write on public.kiosks for all to authenticated
  using (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id))
  with check (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id));
revoke all on public.kiosks from anon;
grant select, delete on public.kiosks to authenticated;
grant insert (business_id, outlet_id, name) on public.kiosks to authenticated;
grant update (name) on public.kiosks to authenticated;

alter table public.orders drop constraint if exists orders_source_check;
alter table public.orders add constraint orders_source_check check (source in ('qr', 'pos', 'kiosk'));

-- create_order: kiosk orders get a K number and their own bill label.
create or replace function public.create_order(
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
  if p_source <> 'kiosk' and (v_label is null or char_length(btrim(v_label)) = 0) then
    raise exception 'Missing table' using errcode = 'P0001';
  end if;
  -- Spam guard for public QR orders: 10 orders per table per 10 minutes.
  if p_source = 'qr' and (
    select count(*) from public.orders
    where outlet_id = p_outlet and table_id = p_table and created_at > now() - interval '10 minutes'
  ) >= 10 then
    raise exception 'Too many orders' using errcode = 'P0001', hint = 'rate';
  end if;
  -- Kiosks: 30 orders per outlet per 10 minutes.
  if p_source = 'kiosk' and (
    select count(*) from public.orders
    where outlet_id = p_outlet and source = 'kiosk' and created_at > now() - interval '10 minutes'
  ) >= 30 then
    raise exception 'Too many orders' using errcode = 'P0001', hint = 'rate';
  end if;

  v_no := (case p_source when 'qr' then 'Q' when 'kiosk' then 'K' else 'C' end) || lpad(public.next_daily_number(p_outlet, 'order')::text, 3, '0');
  if p_source = 'kiosk' then
    v_label := left(v_no || coalesce(' · ' || nullif(btrim(coalesce(p_customer_name, '')), ''), ''), 40);
  end if;

  insert into public.orders (business_id, outlet_id, table_id, table_label, order_no, source, customer_name, customer_session, subtotal, created_by)
  values (
    v_business, p_outlet, p_table, btrim(v_label), v_no,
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
