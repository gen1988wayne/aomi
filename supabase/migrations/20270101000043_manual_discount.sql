-- Manual discount at the till: % or amount off the subtotal (before service
-- charge and SST, like a voucher), with a reason and a manager PIN (café
-- screens run on the business login, so the till always asks for the PIN,
-- like voids; approve_action checks it). Recorded on the bill: who approved
-- it and why. The member payment function takes the discount as
-- optional extra arguments (old callers keep working); it now also runs for a
-- discount without any member or voucher.

alter table public.bills
  add column discount_reason text check (char_length(discount_reason) <= 120),
  add column discount_by uuid references auth.users (id);

drop function public.pay_bill_member(uuid, uuid, text, jsonb, boolean, text, integer, uuid, text);

create function public.pay_bill_member(
  p_client_ref uuid,
  p_outlet uuid,
  p_table_label text,
  p_picks jsonb,
  p_split boolean,
  p_method text,
  p_cash_received integer,
  p_member uuid,
  p_voucher_code text,
  p_disc_kind text default null,
  p_disc_value integer default null,
  p_disc_reason text default null,
  p_pin text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_bill uuid;
  b record;
  o record;
  ls record;
  mv record;
  vt record;
  v_mv uuid;
  v_vname text;
  v_kind text;
  v_value integer;
  v_min integer := 0;
  v_member uuid := p_member;
  v_disc integer := 0;
  v_tot public.bill_totals;
  v_points integer := 0;
  v_stamps integer := 0;
  v_reward record;
  v_manual boolean := p_disc_kind is not null;
  v_approver uuid;
begin
  select * into o from public.outlets where id = p_outlet;
  if o.id is null then raise exception 'Unknown outlet' using errcode = 'P0001'; end if;
  perform public.require_cashier(o.business_id, p_outlet);
  -- Already paid by an earlier try: nothing more to do.
  select id into v_bill from public.bills where outlet_id = p_outlet and client_ref = p_client_ref;
  if v_bill is not null then return v_bill; end if;

  if p_voucher_code is not null and btrim(p_voucher_code) <> '' then
    select * into mv from public.member_vouchers where code = upper(btrim(p_voucher_code)) and business_id = o.business_id for update;
    if mv.id is null then raise exception 'Unknown voucher' using errcode = 'P0001', hint = 'voucherUnknown'; end if;
    if mv.used_at is not null then raise exception 'Voucher used' using errcode = 'P0001', hint = 'voucherUsed'; end if;
    if mv.expires_at < now() then raise exception 'Voucher expired' using errcode = 'P0001', hint = 'voucherExpired'; end if;
    if v_member is not null and v_member <> mv.member_id then
      raise exception 'Voucher belongs to another member' using errcode = 'P0001', hint = 'voucherOther';
    end if;
    v_member := mv.member_id;
    select * into vt from public.vouchers where id = mv.voucher_id;
    v_mv := mv.id; v_vname := vt.name; v_kind := vt.kind; v_value := vt.value; v_min := vt.min_spend;
  end if;
  if v_member is not null and not exists (select 1 from public.members where id = v_member and business_id = o.business_id) then
    raise exception 'Unknown member' using errcode = 'P0001', hint = 'memberUnknown';
  end if;

  -- Manual discount (% or amount off, with a reason), approved by a manager PIN.
  -- One discount per bill: a voucher or a manual discount.
  if v_manual then
    if p_disc_kind not in ('percent', 'amount') or p_disc_value is null or p_disc_value <= 0
       or (p_disc_kind = 'percent' and p_disc_value > 10000) then
      raise exception 'Bad discount' using errcode = 'P0001', hint = 'amount';
    end if;
    if char_length(btrim(coalesce(p_disc_reason, ''))) = 0 then
      raise exception 'A reason is needed' using errcode = 'P0001', hint = 'reason';
    end if;
    if v_mv is not null then
      raise exception 'Voucher and discount together' using errcode = 'P0001', hint = 'oneDiscount';
    end if;
    v_approver := public.approve_action(o.business_id, p_pin);
    -- Wrong PIN: return null (not raise) so the failed attempt is kept for the lockout.
    if v_approver is null then return null; end if;
  end if;

  v_bill := public.pay_bill_ref(p_client_ref, p_outlet, p_table_label, p_picks, p_split, p_method, null);
  select * into b from public.bills where id = v_bill;

  if v_mv is not null then
    if b.subtotal < v_min then
      raise exception 'Minimum spend not reached' using errcode = 'P0001', hint = 'minSpend';
    end if;
    v_disc := public.voucher_discount(b.subtotal, v_kind, v_value);
  end if;
  if v_manual then
    v_disc := public.voucher_discount(b.subtotal, p_disc_kind, p_disc_value);
  end if;
  v_tot := public.calc_totals(b.subtotal - v_disc, b.service_bp, b.sst_bp, o.cash_rounding, o.currency, b.is_cash);
  if p_cash_received is not null and (not b.is_cash or p_cash_received < v_tot.total) then
    raise exception 'Cash received is less than the total' using errcode = 'P0001', hint = 'short';
  end if;

  select * into ls from public.loyalty_settings where business_id = o.business_id;
  if v_member is not null then
    if coalesce(ls.points_on, true) then
      v_points := floor(v_tot.total::numeric * coalesce(ls.points_per_unit, 1) / 100)::integer;
    end if;
    if coalesce(ls.stamps_on, false) then v_stamps := 1; end if;
  end if;

  update public.bills set
    discount = v_disc,
    voucher_name = v_vname,
    discount_reason = case when v_manual then left(btrim(p_disc_reason), 120) end,
    discount_by = v_approver,
    service_charge = v_tot.service_charge, sst = v_tot.sst, rounding = v_tot.rounding, total = v_tot.total,
    cash_received = p_cash_received,
    member_id = v_member,
    member_voucher_id = v_mv,
    points_earned = v_points,
    stamps_earned = v_stamps
  where id = v_bill;

  if v_mv is not null then
    update public.member_vouchers set used_at = now(), used_bill_id = v_bill where id = v_mv;
  end if;
  if v_member is not null then
    update public.members set points = points + v_points, stamps = stamps + v_stamps, visits = visits + 1, last_visit_at = now()
    where id = v_member;
    insert into public.member_ledger (business_id, member_id, outlet_id, bill_id, points, stamps, reason, created_by)
    values (o.business_id, v_member, p_outlet, v_bill, v_points, v_stamps, 'earn', auth.uid());
    -- Full stamp card: swap the stamps for the stamp-card voucher.
    if v_stamps > 0 and (select stamps from public.members where id = v_member) >= ls.stamps_needed then
      select * into v_reward from public.vouchers where business_id = o.business_id and source = 'stamps' and active order by created_at limit 1;
      if v_reward.id is not null then
        update public.members set stamps = stamps - ls.stamps_needed where id = v_member;
        insert into public.member_ledger (business_id, member_id, outlet_id, bill_id, stamps, reason, note, created_by)
        values (o.business_id, v_member, p_outlet, v_bill, -ls.stamps_needed, 'stamp_reward', left(v_reward.name, 200), auth.uid());
        perform public.issue_voucher(v_member, v_reward.id, auth.uid());
      end if;
    end if;
  end if;
  return v_bill;
end $$;

revoke execute on function public.pay_bill_member(uuid, uuid, text, jsonb, boolean, text, integer, uuid, text, text, integer, text, text) from public, anon;
grant execute on function public.pay_bill_member(uuid, uuid, text, jsonb, boolean, text, integer, uuid, text, text, integer, text, text) to authenticated;
