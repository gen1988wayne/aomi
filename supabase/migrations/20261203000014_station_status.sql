-- Kitchen routing: each kitchen screen (station) moves its own part of an
-- order. The bar marking drinks "Ready" no longer moves the food along.
-- The order's own status (seen by the customer and the cashier) is the
-- slowest station that has lines of the order: it is Ready only when every
-- station is Ready, and Served when every station is Served.
-- Stations count when they were online in the last day (a spare tablet left
-- in a drawer does not hold orders back).

create table public.kitchen_ticket_states (
  order_id uuid not null references public.orders (id) on delete cascade,
  screen_id uuid not null references public.kitchen_screens (id) on delete cascade,
  status public.order_status not null,
  changed_at timestamptz not null default now(),
  primary key (order_id, screen_id)
);
alter table public.kitchen_ticket_states enable row level security;
-- Read and written only by the server for paired screens (service role).
revoke all on public.kitchen_ticket_states from anon, authenticated;

-- Does this screen show any line of the order?
create function public.screen_has_lines(p_screen uuid, p_order uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.kitchen_screens s join public.order_lines l on l.order_id = p_order
    where s.id = p_screen and (s.category_ids is null or l.category_id = any (s.category_ids))
  )
$$;

-- Recompute the order's status from its stations.
create function public.recalc_order_status(p_order uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  o record;
  v_status public.order_status;
begin
  select id, outlet_id, status into o from public.orders where id = p_order and cancelled_at is null;
  if o.id is null then return; end if;
  select min(coalesce(st.status, 'new'::public.order_status)) into v_status
  from public.kitchen_screens s
  left join public.kitchen_ticket_states st on st.screen_id = s.id and st.order_id = p_order
  where s.outlet_id = o.outlet_id
    and (st.status is not null or s.last_seen_at > now() - interval '1 day')
    and public.screen_has_lines(s.id, p_order);
  if v_status is not null and v_status <> o.status then
    update public.orders set status = v_status, status_changed_at = now() where id = p_order;
  end if;
end $$;

-- A paired screen moves its part of an order (server only, after checking the screen's token).
create function public.move_station_ticket(p_screen uuid, p_order uuid, p_status public.order_status) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.orders o join public.kitchen_screens s on s.outlet_id = o.outlet_id
    where o.id = p_order and s.id = p_screen and o.cancelled_at is null
  ) then
    return false;
  end if;
  insert into public.kitchen_ticket_states (order_id, screen_id, status) values (p_order, p_screen, p_status)
  on conflict (order_id, screen_id) do update set status = excluded.status, changed_at = now();
  perform public.recalc_order_status(p_order);
  return true;
end $$;

-- Staff changing an order's status directly (e.g. from a staff login) moves every station with it.
create or replace function public.set_order_status(p_order uuid, p_status public.order_status) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_business uuid;
  v_outlet uuid;
begin
  select business_id, outlet_id into v_business, v_outlet from public.orders where id = p_order and cancelled_at is null;
  if v_business is null or not public.can_access_outlet(v_business, v_outlet) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  update public.orders set status = p_status, status_changed_at = now() where id = p_order and status <> p_status;
  update public.kitchen_ticket_states set status = p_status, changed_at = now() where order_id = p_order;
end $$;

revoke execute on function public.screen_has_lines(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.recalc_order_status(uuid) from public, anon, authenticated;
revoke execute on function public.move_station_ticket(uuid, uuid, public.order_status) from public, anon, authenticated;
grant execute on function public.move_station_ticket(uuid, uuid, public.order_status) to service_role;
