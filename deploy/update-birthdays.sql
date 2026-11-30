-- AOMI update: Birthday list with one-tap WhatsApp greetings.
-- Paste into Supabase → SQL Editor → New query → Run (once). Run update-scanner.sql first if you haven't.

-- ===== 20261209000020_birthdays.sql =====
-- Birthday list with one-tap WhatsApp (Members tab → Birthdays).
-- The owner sees members with a birthday this month or next, and sends a
-- greeting by WhatsApp to those who agreed to receive messages. Tapping it
-- issues the birthday voucher (if any) and marks the member as greeted.

alter table public.members add column birthday_sent_year smallint;
alter table public.loyalty_settings add column birthday_message text not null default '' check (char_length(birthday_message) <= 500);

-- Members with a birthday in this month (1–12), in day order. Owners and managers only.
create function public.birthday_members(p_business uuid, p_month integer)
returns table (id uuid, name text, phone text, birthday date, marketing_ok boolean, sent_this_year boolean, voucher_this_year boolean, points integer)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_year integer := extract(year from now() at time zone 'Asia/Kuala_Lumpur');
begin
  if not public.has_business_role(p_business, '{owner,manager}') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_month not between 1 and 12 then raise exception 'Bad month' using errcode = 'P0001'; end if;
  return query
    select m.id, m.name, m.phone, m.birthday, m.marketing_ok,
      coalesce(m.birthday_sent_year = v_year, false),
      exists (
        select 1 from public.member_vouchers mv join public.vouchers v on v.id = mv.voucher_id
        where mv.member_id = m.id and v.source = 'birthday'
          and extract(year from mv.issued_at at time zone 'Asia/Kuala_Lumpur') = v_year
      ),
      m.points
    from public.members m
    where m.business_id = p_business and m.birthday is not null and extract(month from m.birthday) = p_month
    order by extract(day from m.birthday), m.name;
end $$;

-- WhatsApp tapped: mark greeted this year and give the birthday voucher (in the birthday month).
-- Returns how many vouchers were issued now.
create function public.mark_birthday_sent(p_member uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  m record;
begin
  select * into m from public.members where id = p_member;
  if m.id is null or not public.has_business_role(m.business_id, '{owner,manager}') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if not m.marketing_ok then raise exception 'No consent' using errcode = 'P0001', hint = 'noConsent'; end if;
  update public.members set birthday_sent_year = extract(year from now() at time zone 'Asia/Kuala_Lumpur') where id = p_member;
  return public.ensure_birthday_vouchers(p_member);
end $$;

revoke execute on function public.birthday_members(uuid, integer) from public, anon;
grant execute on function public.birthday_members(uuid, integer) to authenticated;
revoke execute on function public.mark_birthday_sent(uuid) from public, anon;
grant execute on function public.mark_birthday_sent(uuid) to authenticated;
