-- AOMI update: Payment screenshots private to payment staff, and deleted 30 days after the pickup is finished.
-- Paste into Supabase → SQL Editor → New query → Run (once). Run update-rate-limits.sql first if you haven't.

-- ===== 20261211000022_receipt_privacy.sql =====
-- Payment screenshots (pickup-receipts bucket) are private customer data.
-- 1. Only staff who take payments (owner, manager, cashier) may view them;
--    kitchen and waiter logins may not.
-- 2. They are deleted automatically some days after the pickup is finished
--    (accepted, rejected or cancelled). The server's daily cleanup calls the
--    two functions below; only the server (service role) can.

create or replace function public.can_view_outlet_file(p_path text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  parts text[] := string_to_array(p_path, '/');
  uuid_re constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if array_length(parts, 1) <> 3 or parts[1] !~ uuid_re or parts[2] !~ uuid_re then return false; end if;
  return public.has_business_role(parts[1]::uuid, '{owner,manager,cashier}')
    and public.can_access_outlet(parts[1]::uuid, parts[2]::uuid);
end $$;

-- Finished pickups whose screenshot is older than p_days (oldest first).
create function public.expired_pickup_receipts(p_days integer, p_limit integer)
returns table (id uuid, receipt_path text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.receipt_path from public.pickup_orders p
  where p.receipt_path is not null
    and p.status in ('accepted', 'rejected', 'cancelled')
    and coalesce(p.decided_at, p.receipt_at, p.created_at) < now() - make_interval(days => greatest(p_days, 1))
  order by coalesce(p.decided_at, p.receipt_at, p.created_at)
  limit least(greatest(p_limit, 1), 1000)
$$;

-- After the files are deleted: forget their paths (only finished pickups, only if unchanged).
create function public.forget_pickup_receipts(p_ids uuid[], p_paths text[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  update public.pickup_orders p set receipt_path = null
  from unnest(p_ids, p_paths) as x(id, path)
  where p.id = x.id and p.receipt_path = x.path and p.status in ('accepted', 'rejected', 'cancelled');
  get diagnostics v_count = row_count;
  return v_count;
end $$;

revoke execute on function public.expired_pickup_receipts(integer, integer) from public, anon, authenticated;
revoke execute on function public.forget_pickup_receipts(uuid[], text[]) from public, anon, authenticated;
grant execute on function public.expired_pickup_receipts(integer, integer) to service_role;
grant execute on function public.forget_pickup_receipts(uuid[], text[]) to service_role;
