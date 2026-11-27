-- Settings: voucher images, and column-level update rights so settings forms
-- can only change what they are meant to (never business_id, currency, ids).

alter table public.outlets
  add column voucher_paths text[] not null default '{}' check (cardinality(voucher_paths) <= 5);

revoke update on public.outlets from authenticated;
grant update (
  name, timezone, sst_bp, service_charge_bp, cash_rounding,
  company_reg_no, sst_reg_no, address, phone, receipt_footer,
  brand_color, theme, logo_path, cover_path, voucher_paths
) on public.outlets to authenticated;

revoke update on public.businesses from authenticated;
grant update (name, default_locale, billing_currency) on public.businesses to authenticated;
