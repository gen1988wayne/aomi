import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { readCustomerLanguages, readFeatures, type CustomerLanguages, type Features } from "@/modules/features/features";
import { isCurrencyCode, type CurrencyCode } from "@/modules/money";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type MemberOutlet = {
  outletId: string;
  businessId: string;
  businessName: string;
  brandColor: string;
  theme: "light" | "dark";
  logoPath: string | null;
  currency: CurrencyCode;
  languages: CustomerLanguages;
  features: Features;
};

/** The cafe a member page belongs to (public info only). */
export async function loadMemberOutlet(outletId: string): Promise<MemberOutlet | null> {
  if (!UUID.test(outletId)) return null;
  const db = createAdminClient();
  if (!db) return null;
  const { data: o } = await db
    .from("outlets")
    .select("id, business_id, currency, brand_color, theme, logo_path, features, businesses ( name )")
    .eq("id", outletId)
    .maybeSingle();
  if (!o) return null;
  return {
    outletId: o.id,
    businessId: o.business_id,
    businessName: (o.businesses as unknown as { name: string }).name,
    brandColor: o.brand_color,
    theme: o.theme === "dark" ? "dark" : "light",
    logoPath: o.logo_path,
    currency: isCurrencyCode(o.currency) ? o.currency : "MYR",
    languages: readCustomerLanguages(o.features),
    features: readFeatures(o.features),
  };
}

export type VoucherInfo = { kind: "percent" | "amount"; value: number; minSpend: number; name: string };
export type MemberVoucher = VoucherInfo & { id: string; code: string; expiresAt: string; usedAt: string | null };
export type RedeemOption = VoucherInfo & { id: string; pointsCost: number };
export type Loyalty = { pointsOn: boolean; pointsPerUnit: number; stampsOn: boolean; stampsNeeded: number };

export type MemberAccount = {
  id: string;
  name: string;
  phone: string;
  points: number;
  stamps: number;
  vouchers: MemberVoucher[];
  redeem: RedeemOption[];
  loyalty: Loyalty;
};

export const DEFAULT_LOYALTY: Loyalty = { pointsOn: true, pointsPerUnit: 1, stampsOn: false, stampsNeeded: 10 };

export function toLoyalty(r: { points_on: boolean; points_per_unit: number; stamps_on: boolean; stamps_needed: number } | null | undefined): Loyalty {
  return r ? { pointsOn: r.points_on, pointsPerUnit: r.points_per_unit, stampsOn: r.stamps_on, stampsNeeded: r.stamps_needed } : DEFAULT_LOYALTY;
}

type VRow = { name: string; kind: string; value: number; min_spend: number };
const info = (v: VRow): VoucherInfo => ({ name: v.name, kind: v.kind === "percent" ? "percent" : "amount", value: v.value, minSpend: v.min_spend });

/** A signed-in member's points, stamps and vouchers (birthday vouchers are given here). */
export async function loadMemberAccount(memberId: string, businessId: string): Promise<MemberAccount | null> {
  const db = createAdminClient();
  if (!db) return null;
  const { data: m } = await db.from("members").select("id, name, phone, points, stamps").eq("id", memberId).eq("business_id", businessId).maybeSingle();
  if (!m) return null;
  await db.rpc("ensure_birthday_vouchers", { p_member: memberId });
  const [vouchers, options, loyalty, crm] = await Promise.all([
    db
      .from("member_vouchers")
      .select("id, code, expires_at, used_at, vouchers ( name, kind, value, min_spend )")
      .eq("member_id", memberId)
      .is("used_at", null)
      .gt("expires_at", new Date().toISOString())
      .order("expires_at"),
    db.from("vouchers").select("id, name, kind, value, min_spend, points_cost").eq("business_id", businessId).eq("source", "points").eq("active", true).order("points_cost"),
    db.from("loyalty_settings").select("points_on, points_per_unit, stamps_on, stamps_needed").eq("business_id", businessId).maybeSingle(),
    db.rpc("business_has_addon", { p_business: businessId, p_addon: "crm_vouchers" }),
  ]);
  return {
    id: m.id,
    name: m.name,
    phone: m.phone,
    points: m.points,
    stamps: m.stamps,
    vouchers: (vouchers.data ?? []).map((v) => ({ id: v.id, code: v.code, expiresAt: v.expires_at, usedAt: v.used_at, ...info(v.vouchers as unknown as VRow) })),
    // Swapping points for vouchers is part of CRM & vouchers.
    redeem: crm.data !== true ? [] : (options.data ?? []).map((v) => ({ id: v.id, pointsCost: v.points_cost ?? 0, ...info(v) })),
    loyalty: toLoyalty(loyalty.data),
  };
}

/** What the cashier scans: a member card or a voucher. */
export { MEMBER_QR_PREFIX, VOUCHER_QR_PREFIX } from "./codes";
