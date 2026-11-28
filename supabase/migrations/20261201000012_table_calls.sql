-- Table calls: customers tap "Call waiter" or "Request bill" on the QR page;
-- the cashier screen shows them until staff mark them done.

create table public.table_calls (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  table_id uuid not null references public.dining_tables (id) on delete cascade,
  table_label text not null,
  kind text not null check (kind in ('waiter', 'bill')),
  created_at timestamptz not null default now(),
  done_at timestamptz,
  done_by uuid references auth.users (id)
);
-- One waiting call of each kind per table: tapping again doesn't stack up.
create unique index table_calls_one_open_idx on public.table_calls (table_id, kind) where done_at is null;
create index table_calls_outlet_idx on public.table_calls (outlet_id, created_at desc);

alter table public.table_calls enable row level security;
create policy table_calls_select on public.table_calls for select to authenticated
  using (public.can_access_outlet(business_id, outlet_id));
revoke all on public.table_calls from anon;
grant select on public.table_calls to authenticated;

-- Called by the server for the public QR page (service role only).
-- Returns the waiting call (new or existing) so the page can show it.
create function public.call_table(p_table uuid, p_kind text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  t record;
  v_id uuid;
begin
  if p_kind not in ('waiter', 'bill') then raise exception 'Bad kind' using errcode = 'P0001', hint = 'kind'; end if;
  select d.id, d.label, d.outlet_id, o.business_id into t
    from public.dining_tables d join public.outlets o on o.id = d.outlet_id where d.id = p_table;
  if t.id is null then raise exception 'Unknown table' using errcode = 'P0001'; end if;
  select id into v_id from public.table_calls where table_id = p_table and kind = p_kind and done_at is null;
  if v_id is not null then return v_id; end if;
  if (select count(*) from public.table_calls where table_id = p_table and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'Too many calls' using errcode = 'P0001', hint = 'rate';
  end if;
  insert into public.table_calls (business_id, outlet_id, table_id, table_label, kind)
  values (t.business_id, t.outlet_id, p_table, t.label, p_kind)
  on conflict (table_id, kind) where done_at is null do nothing
  returning id into v_id;
  return coalesce(v_id, (select id from public.table_calls where table_id = p_table and kind = p_kind and done_at is null));
end $$;

-- Staff mark a call as handled (any till role).
create function public.finish_table_call(p_call uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  c record;
begin
  select * into c from public.table_calls where id = p_call for update;
  if c.id is null then raise exception 'Unknown call' using errcode = 'P0001'; end if;
  perform public.require_cashier(c.business_id, c.outlet_id);
  if c.done_at is null then
    update public.table_calls set done_at = now(), done_by = auth.uid() where id = p_call;
  end if;
end $$;

revoke execute on function public.call_table(uuid, text) from public, anon, authenticated;
grant execute on function public.call_table(uuid, text) to service_role;
revoke execute on function public.finish_table_call(uuid) from public, anon;
grant execute on function public.finish_table_call(uuid) to authenticated;
