-- Offline support: idempotent order creation and payment.
-- The tablet gives each queued action a random client_ref; replaying the same
-- action (after a lost connection, a retry or a double tap) returns the first
-- result instead of creating a second order or receipt.

alter table public.orders add column client_ref uuid;
create unique index orders_client_ref_idx on public.orders (outlet_id, client_ref) where client_ref is not null;
alter table public.bills add column client_ref uuid;
create unique index bills_client_ref_idx on public.bills (outlet_id, client_ref) where client_ref is not null;

create function public.create_order_ref(
  p_client_ref uuid,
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
  v_id uuid;
  v_no text;
begin
  perform pg_advisory_xact_lock(hashtext(p_outlet::text || p_client_ref::text));
  select o.id, o.order_no into v_id, v_no from public.orders o where o.outlet_id = p_outlet and o.client_ref = p_client_ref;
  if v_id is null then
    select c.order_id, c.order_no into v_id, v_no
    from public.create_order(p_outlet, p_table, p_table_label, p_source, p_customer_name, p_session, p_created_by, p_lines) c;
    update public.orders set client_ref = p_client_ref where id = v_id;
  end if;
  return query select v_id, v_no;
end $$;
revoke execute on function public.create_order_ref(uuid, uuid, uuid, text, text, text, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.create_order_ref(uuid, uuid, uuid, text, text, text, uuid, uuid, jsonb) to service_role;

-- p_picks items: {"lineId": uuid, "qty": n} or, for orders created offline,
-- {"orderRef": client_ref, "position": n, "qty": n}. p_split marks a split receipt.
create function public.pay_bill_ref(
  p_client_ref uuid,
  p_outlet uuid,
  p_table_label text,
  p_picks jsonb,
  p_split boolean,
  p_method text,
  p_cash_received integer default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_bill uuid;
  v_pick jsonb;
  v_line uuid;
  v_resolved jsonb := '[]';
  v_business uuid;
begin
  select business_id into v_business from public.outlets where id = p_outlet;
  if v_business is null then raise exception 'Unknown outlet' using errcode = 'P0001'; end if;
  perform public.require_cashier(v_business, p_outlet);
  perform pg_advisory_xact_lock(hashtext(p_outlet::text || p_client_ref::text));
  select id into v_bill from public.bills where outlet_id = p_outlet and client_ref = p_client_ref;
  if v_bill is not null then
    return v_bill;
  end if;
  if p_picks is not null then
    if jsonb_typeof(p_picks) <> 'array' then raise exception 'Bad picks' using errcode = 'P0001', hint = 'line'; end if;
    for v_pick in select * from jsonb_array_elements(p_picks) loop
      if v_pick ? 'orderRef' then
        select l.id into v_line from public.order_lines l join public.orders o on o.id = l.order_id
        where o.outlet_id = p_outlet and o.client_ref = (v_pick ->> 'orderRef')::uuid
          and l.position = (v_pick ->> 'position')::integer and l.bill_id is null
        order by l.qty desc limit 1;
        if v_line is null then raise exception 'Line not on this bill' using errcode = 'P0001', hint = 'line'; end if;
        v_resolved := v_resolved || jsonb_build_object('lineId', v_line, 'qty', v_pick -> 'qty');
      else
        v_resolved := v_resolved || jsonb_build_array(v_pick);
      end if;
    end loop;
  end if;
  v_bill := public.pay_bill(p_outlet, p_table_label, case when p_picks is null then null else v_resolved end, p_method, p_cash_received);
  update public.bills set client_ref = p_client_ref, split = coalesce(p_split, p_picks is not null) where id = v_bill;
  return v_bill;
end $$;
revoke execute on function public.pay_bill_ref(uuid, uuid, text, jsonb, boolean, text, integer) from public, anon;
grant execute on function public.pay_bill_ref(uuid, uuid, text, jsonb, boolean, text, integer) to authenticated;
