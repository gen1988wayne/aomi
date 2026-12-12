"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import type { PaymentMethod } from "@/modules/cashier/data";
import { isMediaPathFor, MEDIA_BUCKET } from "@/modules/media/media";
import { DEMO_PAY_QR } from "@/modules/demo/menu";
import { cleanReviewUrl } from "@/modules/feedback/feedback";
import { presetFeatures, SERVICE_STYLES, type ServiceStyle } from "@/modules/features/presets";
import { CATALOG_IDS } from "@/modules/features/catalog";
import { cleanFeatures, readCustomerLanguages } from "@/modules/features/features";
import { isLocale } from "@/modules/i18n/config";
import { isCurrencyCode, percentToBp } from "@/modules/money";
import { businessHas, outletHas } from "@/modules/plans/server";
import { getOutletContext } from "@/modules/tenancy/outlet";
import { portalFor } from "@/modules/accounts/portal-access";
import { can, type Permission } from "@/modules/tenancy/roles";

export type SettingsResult = { ok: true } | { ok: false; error: "notAllowed" | "invalid" | "percent" | "failed" | "duplicate" | "needCash" | "needQr" | "plan" | "currencyLocked" };

/**
 * Portal settings (the default) need the Backend Portal open for this
 * business (owner's or manager's ID + PIN). Café settings (display) follow the
 * login's permission.
 */
async function guard(outletId: string, area: "portal" | "cafe" = "portal", permission: Permission = "outlet.settings") {
  const ctx = await getOutletContext(outletId);
  if (!can(ctx.role, permission)) return null;
  if (area === "portal" && !(await portalFor(ctx.business.id))) return null;
  return { ctx, db: (await createClient())! };
}

function done(outletId: string): SettingsResult {
  revalidatePath(`/app/o/${outletId}`, "layout");
  revalidatePath(`/portal/o/${outletId}`, "layout");
  return { ok: true };
}

const opt = (max: number) => z.string().trim().max(max).transform((v) => v || null);

const businessSchema = z.object({
  businessName: z.string().trim().min(1).max(80),
  outletName: z.string().trim().min(1).max(80),
  companyRegNo: opt(40),
  sstRegNo: opt(40),
  address: opt(300),
  phone: opt(30),
  receiptFooter: opt(200),
});

export async function saveBusiness(outletId: string, input: z.input<typeof businessSchema>): Promise<SettingsResult> {
  const g = await guard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  const p = businessSchema.safeParse(input);
  if (!p.success) return { ok: false, error: "invalid" };
  const d = p.data;
  if (d.businessName !== g.ctx.business.name) {
    if (!can(g.ctx.role, "business.edit")) return { ok: false, error: "notAllowed" };
    const { error } = await g.db.from("businesses").update({ name: d.businessName }).eq("id", g.ctx.business.id);
    if (error) return { ok: false, error: "failed" };
  }
  const { error } = await g.db
    .from("outlets")
    .update({ name: d.outletName, company_reg_no: d.companyRegNo, sst_reg_no: d.sstRegNo, address: d.address, phone: d.phone, receipt_footer: d.receiptFooter })
    .eq("id", outletId);
  return error ? { ok: false, error: "failed" } : done(outletId);
}

export async function saveTaxes(
  outletId: string,
  input: { sst: string; service: string; cashRounding: boolean; taxName?: string; currency?: string },
): Promise<SettingsResult> {
  const g = await guard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  // Left out (e.g. AOMI AI changing a rate): keep the outlet's tax name.
  const taxName = input.taxName === undefined ? undefined : input.taxName.trim();
  if (taxName !== undefined && (!taxName || taxName.length > 12)) return { ok: false, error: "invalid" };
  if (input.currency !== undefined && input.currency !== g.ctx.outlet.currency) {
    if (!isCurrencyCode(input.currency)) return { ok: false, error: "invalid" };
    const { error } = await g.db.rpc("set_outlet_currency", { p_outlet: outletId, p_currency: input.currency });
    if (error) return { ok: false, error: error.message.includes("currency_locked") ? "currencyLocked" : "failed" };
  }
  let sst: number, service: number;
  try {
    sst = percentToBp(input.sst || "0");
    service = percentToBp(input.service || "0");
  } catch {
    return { ok: false, error: "percent" };
  }
  if (sst > 3000 || service > 3000) return { ok: false, error: "percent" };
  const { error } = await g.db
    .from("outlets")
    .update({ sst_bp: sst, service_charge_bp: service, cash_rounding: !!input.cashRounding, ...(taxName ? { tax_name: taxName } : {}) })
    .eq("id", outletId);
  return error ? { ok: false, error: "failed" } : done(outletId);
}

const methodSchema = z.object({
  id: z.string().regex(/^[a-z0-9_-]{1,40}$/),
  on: z.boolean(),
  cash: z.boolean().optional(),
  custom: z.boolean().optional(),
  name: z.string().trim().min(1).max(30).optional(),
});

export async function savePaymentMethods(outletId: string, methods: PaymentMethod[]): Promise<SettingsResult> {
  const g = await guard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  const p = z.array(methodSchema).max(30).safeParse(methods);
  if (!p.success) return { ok: false, error: "invalid" };
  const names = p.data.filter((m) => m.custom).map((m) => m.name!.toLowerCase());
  if (new Set(names).size !== names.length || new Set(p.data.map((m) => m.id)).size !== p.data.length) return { ok: false, error: "duplicate" };
  if (!p.data.some((m) => m.id === "cash")) return { ok: false, error: "needCash" };
  // Built-in methods keep their fixed id and flags; only custom ones carry a name.
  const clean = p.data.map((m) => (m.custom ? { id: m.id, on: m.on, custom: true, name: m.name } : { id: m.id, on: m.on, ...(m.id === "cash" ? { cash: true } : {}) }));
  const { error } = await g.db.rpc("set_payment_methods", { p_outlet: outletId, p_methods: clean });
  return error ? { ok: false, error: "failed" } : done(outletId);
}

const brandingSchema = z.object({
  brandColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  logoPath: z.string().nullable(),
  coverPath: z.string().nullable(),
  voucherPaths: z.array(z.string()).max(5),
});

export async function saveBranding(outletId: string, input: z.input<typeof brandingSchema>): Promise<SettingsResult> {
  const g = await guard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  const p = brandingSchema.safeParse(input);
  if (!p.success) return { ok: false, error: "invalid" };
  const d = p.data;
  const paths = [d.logoPath, d.coverPath, ...d.voucherPaths].filter((x): x is string => !!x);
  if (!paths.every((x) => isMediaPathFor(x, g.ctx.business.id, outletId))) return { ok: false, error: "invalid" };
  const { data: cur } = await g.db.from("outlets").select("logo_path, cover_path, voucher_paths").eq("id", outletId).single();
  const { error } = await g.db
    .from("outlets")
    .update({ brand_color: d.brandColor.toLowerCase(), logo_path: d.logoPath, cover_path: d.coverPath, voucher_paths: d.voucherPaths })
    .eq("id", outletId);
  if (error) return { ok: false, error: "failed" };
  // Best effort: delete images no longer used.
  const old = [cur?.logo_path, cur?.cover_path, ...((cur?.voucher_paths as string[]) ?? [])].filter((x): x is string => !!x && !paths.includes(x));
  if (old.length) await g.db.storage.from(MEDIA_BUCKET).remove(old);
  return done(outletId);
}

export async function saveTheme(outletId: string, theme: "light" | "dark"): Promise<SettingsResult> {
  const g = await guard(outletId, "cafe");
  if (!g) return { ok: false, error: "notAllowed" };
  if (theme !== "light" && theme !== "dark") return { ok: false, error: "invalid" };
  const { error } = await g.db.from("outlets").update({ theme }).eq("id", outletId);
  return error ? { ok: false, error: "failed" } : done(outletId);
}

/** Switch optional features on or off for this outlet. */
export async function saveFeatures(outletId: string, features: Record<string, boolean>): Promise<SettingsResult> {
  const g = await guard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  return saveOutletOptions(g.db, outletId, cleanFeatures(features));
}

/** Languages customers can choose on the QR page, and the one it opens in. */
export async function saveCustomerLanguages(outletId: string, input: { locales: string[]; defaultLocale: string }): Promise<SettingsResult> {
  const g = await guard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  const locales = Array.isArray(input?.locales) ? input.locales.filter(isLocale) : [];
  if (!locales.length || !isLocale(input.defaultLocale)) return { ok: false, error: "invalid" };
  return saveOutletOptions(g.db, outletId, readCustomerLanguages({ locales, defaultLocale: input.defaultLocale }));
}

/** Features and customer languages share one stored value: change only the given keys. */
async function saveOutletOptions(db: NonNullable<Awaited<ReturnType<typeof createClient>>>, outletId: string, patch: Record<string, unknown>): Promise<SettingsResult> {
  const { data: cur } = await db.from("outlets").select("features").eq("id", outletId).single();
  const base = cur?.features && typeof cur.features === "object" && !Array.isArray(cur.features) ? (cur.features as Record<string, unknown>) : {};
  const { error } = await db.from("outlets").update({ features: { ...base, ...patch } }).eq("id", outletId);
  return error ? { ok: false, error: "failed" } : done(outletId);
}

// ----------------------------------------------------------------- loyalty
const loyaltySchema = z.object({
  pointsOn: z.boolean(),
  pointsPerUnit: z.number().int().min(1).max(100),
  stampsOn: z.boolean(),
  stampsNeeded: z.number().int().min(2).max(50),
});

export async function saveLoyalty(outletId: string, input: z.input<typeof loyaltySchema>): Promise<SettingsResult> {
  const g = await guard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  const p = loyaltySchema.safeParse(input);
  if (!p.success) return { ok: false, error: "invalid" };
  const { error } = await g.db.from("loyalty_settings").upsert({
    business_id: g.ctx.business.id,
    points_on: p.data.pointsOn,
    points_per_unit: p.data.pointsPerUnit,
    stamps_on: p.data.stampsOn,
    stamps_needed: p.data.stampsNeeded,
    updated_at: new Date().toISOString(),
  });
  return error ? { ok: false, error: "failed" } : done(outletId);
}

const voucherSchema = z
  .object({
    name: z.string().trim().min(1).max(60),
    kind: z.enum(["percent", "amount"]),
    /** basis points for percent, sen/cents for amount */
    value: z.number().int().min(1),
    minSpend: z.number().int().min(0).max(100_000_000),
    source: z.enum(["points", "birthday", "welcome", "stamps", "manual"]),
    pointsCost: z.number().int().min(1).max(1_000_000).nullable(),
    validDays: z.number().int().min(1).max(366),
  })
  .refine((v) => v.kind !== "percent" || v.value <= 10000)
  .refine((v) => v.source !== "points" || v.pointsCost !== null);

/** Create or edit a voucher type. Vouchers are never deleted (members may hold them): switch them off instead. */
export async function saveVoucher(outletId: string, id: string | null, input: z.input<typeof voucherSchema>): Promise<SettingsResult> {
  const g = await guard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  if (!(await businessHas(g.ctx.business.id, "crm_vouchers"))) return { ok: false, error: "plan" };
  const p = voucherSchema.safeParse(input);
  if (!p.success || (id !== null && !z.uuid().safeParse(id).success)) return { ok: false, error: "invalid" };
  const row = {
    name: p.data.name,
    kind: p.data.kind,
    value: p.data.value,
    min_spend: p.data.minSpend,
    source: p.data.source,
    points_cost: p.data.source === "points" ? p.data.pointsCost : null,
    valid_days: p.data.validDays,
  };
  const { error } = id
    ? await g.db.from("vouchers").update(row).eq("id", id).eq("business_id", g.ctx.business.id)
    : await g.db.from("vouchers").insert({ ...row, business_id: g.ctx.business.id });
  return error ? { ok: false, error: "failed" } : done(outletId);
}

export async function setVoucherActive(outletId: string, id: string, active: boolean): Promise<SettingsResult> {
  const g = await guard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "invalid" };
  if (active && !(await businessHas(g.ctx.business.id, "crm_vouchers"))) return { ok: false, error: "plan" };
  const { error } = await g.db.from("vouchers").update({ active: !!active }).eq("id", id).eq("business_id", g.ctx.business.id);
  return error ? { ok: false, error: "failed" } : done(outletId);
}

// ------------------------------------------------------------------ self pickup
const pickupSchema = z.object({ enabled: z.boolean(), payQrPath: z.string().nullable(), payNote: z.string().trim().max(120) });

/** Self pickup on/off, the cafe's payment QR picture and a note under it. */
export async function savePickup(outletId: string, input: z.input<typeof pickupSchema>): Promise<SettingsResult> {
  const g = await guard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  const p = pickupSchema.safeParse(input);
  if (!p.success) return { ok: false, error: "invalid" };
  const d = p.data;
  const demoQr = g.ctx.business.isDemo && d.payQrPath === DEMO_PAY_QR;
  if (d.payQrPath && !demoQr && !isMediaPathFor(d.payQrPath, g.ctx.business.id, outletId)) return { ok: false, error: "invalid" };
  if (d.enabled && !d.payQrPath) return { ok: false, error: "needQr" };
  if (d.enabled && !(await outletHas(outletId, "takeaway"))) return { ok: false, error: "plan" };
  const { data: cur } = await g.db.from("pickup_settings").select("pay_qr_path").eq("outlet_id", outletId).maybeSingle();
  const { error } = await g.db
    .from("pickup_settings")
    .upsert({ outlet_id: outletId, business_id: g.ctx.business.id, enabled: d.enabled, pay_qr_path: d.payQrPath, pay_note: d.payNote, updated_at: new Date().toISOString() });
  if (error) return { ok: false, error: "failed" };
  if (cur?.pay_qr_path && cur.pay_qr_path !== d.payQrPath && !cur.pay_qr_path.startsWith("/")) await g.db.storage.from(MEDIA_BUCKET).remove([cur.pay_qr_path]);
  return done(outletId);
}

// ------------------------------------------------------------------ scanner phones
export async function setPhoneScanner(outletId: string, on: boolean): Promise<SettingsResult> {
  const g = await guard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  return saveOutletOptions(g.db, outletId, { phoneScanner: on === true });
}

/** Pair a new cafe phone: returns nothing; the page shows its link and QR. */
export async function addScannerPhone(outletId: string, name: string): Promise<SettingsResult> {
  const g = await guard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  const n = z.string().trim().min(1).max(40).safeParse(name);
  if (!n.success) return { ok: false, error: "invalid" };
  const { count } = await g.db.from("scanner_devices").select("id", { count: "exact", head: true }).eq("outlet_id", outletId);
  if ((count ?? 0) >= 10) return { ok: false, error: "invalid" };
  const { error } = await g.db.from("scanner_devices").insert({ business_id: g.ctx.business.id, outlet_id: outletId, name: n.data });
  return error ? { ok: false, error: "failed" } : done(outletId);
}

/** Unpair a phone: its link stops working at once. */
export async function removeScannerPhone(outletId: string, id: string): Promise<SettingsResult> {
  const g = await guard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "invalid" };
  const { error } = await g.db.from("scanner_devices").delete().eq("id", id).eq("outlet_id", outletId);
  return error ? { ok: false, error: "failed" } : done(outletId);
}

// ------------------------------------------------------------------ feedback & Google reviews
/** Feedback on/off and the cafe's Google review link. */
export async function saveFeedbackSettings(outletId: string, input: { on: boolean; googleUrl: string }): Promise<SettingsResult> {
  const g = await guard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  const url = cleanReviewUrl(String(input?.googleUrl ?? ""));
  if (url === "invalid" || typeof input?.on !== "boolean") return { ok: false, error: "invalid" };
  const { error } = await g.db.from("outlets").update({ google_review_url: url }).eq("id", outletId);
  if (error) return { ok: false, error: "failed" };
  return saveOutletOptions(g.db, outletId, { feedback: input.on });
}

// ------------------------------------------------------------------ features hub
/** "How do you serve customers?": set all feature switches for that style. */
export async function applyServiceStyle(outletId: string, style: string): Promise<SettingsResult> {
  const g = await guard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  if (!(SERVICE_STYLES as readonly string[]).includes(style)) return { ok: false, error: "invalid" };
  return saveOutletOptions(g.db, outletId, presetFeatures(style as ServiceStyle));
}

/** 👍 (1), 👎 (-1) or clear (0) a feature: tells the AOMI team what owners find useful. */
export async function voteFeature(outletId: string, feature: string, vote: number): Promise<SettingsResult> {
  const ctx = await getOutletContext(outletId);
  const db = (await createClient())!;
  if (!CATALOG_IDS.includes(feature) || ![1, -1, 0].includes(vote)) return { ok: false, error: "invalid" };
  const { error } = vote === 0
    ? await db.from("feature_votes").delete().eq("business_id", ctx.business.id).eq("user_id", ctx.userId).eq("feature", feature)
    : await db.from("feature_votes").upsert({ business_id: ctx.business.id, user_id: ctx.userId, feature, vote, updated_at: new Date().toISOString() });
  return error ? { ok: false, error: "failed" } : { ok: true };
}
