-- AOMI update: e-Invoice / tax invoice requests (run once in Supabase SQL Editor)
-- Tax invoice requests: the customer scans the QR on their receipt and asks for
-- a tax invoice in their name (MY: LHDN e-Invoice · TH: full tax invoice ·
-- VN: e-invoice). The country follows the bill's currency. Requests stay open
-- until the end of the receipt's month (outlet time zone). Only the server
-- writes requests; the owner and managers read them and mark them issued.

alter table public.outlets
  add column if not exists einvoice_on boolean not null default false,
  -- The café's own tax details: {tin, msic, activity, branch} (checked by the app per country).
  add column if not exists einvoice_seller jsonb not null default '{}'::jsonb
    check (jsonb_typeof(einvoice_seller) = 'object' and length(einvoice_seller::text) <= 1000);
grant update (einvoice_on, einvoice_seller) on public.outlets to authenticated;

create table if not exists public.invoice_requests (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  bill_id uuid not null unique references public.bills (id) on delete cascade,
  country char(2) not null check (country in ('MY', 'TH', 'VN')),
  -- {type, name, tin, idType, idNo, sstNo, email, phone, address, postcode, city, state, branch}
  buyer jsonb not null check (jsonb_typeof(buyer) = 'object' and length(buyer::text) <= 2000),
  status text not null default 'new' check (status in ('new', 'issued')),
  -- e.g. the MyInvois UUID or the invoice number from the invoice software
  issued_ref text not null default '' check (char_length(issued_ref) <= 100),
  issued_at timestamptz,
  issued_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists invoice_requests_outlet_idx on public.invoice_requests (outlet_id, created_at desc);

alter table public.invoice_requests enable row level security;
-- Buyers' ID numbers: owners and managers only.
drop policy if exists invoice_requests_select on public.invoice_requests;
create policy invoice_requests_select on public.invoice_requests for select to authenticated
  using (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id));
drop policy if exists invoice_requests_update on public.invoice_requests;
create policy invoice_requests_update on public.invoice_requests for update to authenticated
  using (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id))
  with check (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id));
revoke all on public.invoice_requests from anon, authenticated;
grant select on public.invoice_requests to authenticated;
grant update (status, issued_ref, issued_at, issued_by) on public.invoice_requests to authenticated;

-- Server only: save a customer's request for a receipt (checked again here).
create or replace function public.request_invoice(p_bill uuid, p_buyer jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  b record;
  o record;
  v_country text;
  v_id uuid;
begin
  select id, business_id, outlet_id, paid_at, voided_at, currency into b from public.bills where id = p_bill;
  if not found then raise exception 'Unknown receipt' using errcode = 'P0001', hint = 'not_found'; end if;
  select einvoice_on, timezone into o from public.outlets where id = b.outlet_id;
  v_country := case b.currency when 'MYR' then 'MY' when 'THB' then 'TH' when 'VND' then 'VN' end;
  if not coalesce(o.einvoice_on, false) or v_country is null then
    raise exception 'Not offered' using errcode = 'P0001', hint = 'off';
  end if;
  if b.voided_at is not null then raise exception 'Voided' using errcode = 'P0001', hint = 'voided'; end if;
  if to_char(b.paid_at at time zone o.timezone, 'YYYY-MM') <> to_char(now() at time zone o.timezone, 'YYYY-MM') then
    raise exception 'Month closed' using errcode = 'P0001', hint = 'closed';
  end if;
  if exists (select 1 from public.invoice_requests where bill_id = p_bill) then
    raise exception 'Already requested' using errcode = 'P0001', hint = 'exists';
  end if;
  if (select count(*) from public.invoice_requests where outlet_id = b.outlet_id and created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'Too many' using errcode = 'P0001', hint = 'rate';
  end if;
  if p_buyer is null or jsonb_typeof(p_buyer) <> 'object' or coalesce(btrim(p_buyer ->> 'name'), '') = '' then
    raise exception 'Buyer details missing' using errcode = 'P0001', hint = 'invalid';
  end if;
  insert into public.invoice_requests (business_id, outlet_id, bill_id, country, buyer)
  values (b.business_id, b.outlet_id, p_bill, v_country, p_buyer)
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.request_invoice(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.request_invoice(uuid, jsonb) to service_role;
