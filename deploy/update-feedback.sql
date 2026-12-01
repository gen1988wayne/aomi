-- AOMI update: Feedback after payment + Google review link.
-- Paste into Supabase → SQL Editor → New query → Run (once).

-- ===== 20261214000025_feedback.sql =====
-- Customer feedback after payment, with a link to the cafe's Google review page.
-- Customers rate 1–5 stars from their phone (table QR page after paying, or a
-- counter feedback link). Happy customers are invited to post on Google; anyone
-- can leave a private note for the owner. Written by the server only.

alter table public.outlets add column google_review_url text
  check (google_review_url is null or (google_review_url ~ '^https://[^[:space:]]+$' and char_length(google_review_url) between 12 and 300));
grant update (google_review_url) on public.outlets to authenticated;

create table public.feedback (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  bill_id uuid references public.bills (id) on delete set null,
  table_label text check (char_length(table_label) <= 40),
  rating integer not null check (rating between 1 and 5),
  comment text not null default '' check (char_length(comment) <= 500),
  contact text not null default '' check (char_length(contact) <= 80),
  -- table: from the table QR page after paying · link: the counter feedback link
  source text not null check (source in ('table', 'link')),
  opened_google boolean not null default false,
  created_at timestamptz not null default now()
);
create index feedback_outlet_idx on public.feedback (outlet_id, created_at desc);
create unique index feedback_bill_once on public.feedback (bill_id) where bill_id is not null;

alter table public.feedback enable row level security;
create policy feedback_select on public.feedback for select to authenticated
  using (public.can_access_outlet(business_id, outlet_id));
revoke all on public.feedback from anon, authenticated;
grant select on public.feedback to authenticated;

-- Server only: save a rating (one per bill; at most 30 per outlet in 10 minutes).
create function public.submit_feedback(p_outlet uuid, p_bill uuid, p_table_label text, p_rating integer, p_comment text, p_contact text, p_source text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_business uuid;
  v_id uuid;
begin
  select business_id into v_business from public.outlets where id = p_outlet;
  if v_business is null then raise exception 'Unknown outlet' using errcode = 'P0001'; end if;
  if p_bill is not null and not exists (select 1 from public.bills where id = p_bill and outlet_id = p_outlet) then
    raise exception 'Unknown bill' using errcode = 'P0001', hint = 'invalid';
  end if;
  if (select count(*) from public.feedback where outlet_id = p_outlet and created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'Too many' using errcode = 'P0001', hint = 'rate';
  end if;
  insert into public.feedback (business_id, outlet_id, bill_id, table_label, rating, comment, contact, source)
  values (v_business, p_outlet, p_bill, nullif(left(btrim(coalesce(p_table_label, '')), 40), ''), p_rating,
          left(btrim(coalesce(p_comment, '')), 500), left(btrim(coalesce(p_contact, '')), 80), case when p_source = 'table' then 'table' else 'link' end)
  on conflict (bill_id) where bill_id is not null do update set
    rating = excluded.rating,
    comment = case when excluded.comment <> '' then excluded.comment else public.feedback.comment end,
    contact = case when excluded.contact <> '' then excluded.contact else public.feedback.contact end
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.submit_feedback(uuid, uuid, text, integer, text, text, text) from public, anon, authenticated;
grant execute on function public.submit_feedback(uuid, uuid, text, integer, text, text, text) to service_role;
