/**
 * Plans & prices (shared, browser-safe). AOMI Admin can change these without
 * a deploy; src/config/pricing.ts holds the defaults. Amounts are minor units
 * (sen / cents). Shared by AOMI products: new products add their own add-ons.
 */
import { z } from "zod";
import { ADDONS, ALL_IN_PRO, FOUNDING_OFFER, FREE_PLAN, PRO_TRIAL_DAYS, TRIAL_DAYS, type AddonId } from "@/config/pricing";

export const ADDON_IDS = Object.keys(ADDONS) as AddonId[];

const money = z.number().int().min(0).max(10_000_000);
const priceSchema = z.object({ MYR: money, USD: money });

export const planSettingsSchema = z.object({
  /** Per add-on: monthly price; sold = can be bought on its own (else All-in Pro only). */
  addons: z.record(z.string(), z.object({ sold: z.boolean(), monthly: priceSchema })),
  pro: z.object({ monthly: priceSchema, yearly: priceSchema }),
  limits: z.object({
    freeTables: z.number().int().min(1).max(500),
    freeHistoryDays: z.number().int().min(7).max(3660),
    /** Added later: older saved settings don't have it yet. */
    freePopups: z.number().int().min(0).max(50).default(FREE_PLAN.popups),
  }),
  trials: z.object({ addonDays: z.number().int().min(0).max(365), proDays: z.number().int().min(0).max(365) }),
  founding: z.object({ slots: z.number().int().min(0).max(100_000), discountPct: z.number().int().min(0).max(100) }),
});
export type PlanSettings = z.infer<typeof planSettingsSchema>;

/** Today's prices from src/config/pricing.ts. */
export const DEFAULT_PLAN_SETTINGS: PlanSettings = {
  addons: Object.fromEntries(
    ADDON_IDS.map((id) => [id, { sold: ADDONS[id].monthly !== null, monthly: { MYR: ADDONS[id].monthly?.MYR ?? 0, USD: ADDONS[id].monthly?.USD ?? 0 } }]),
  ),
  pro: { monthly: { MYR: ALL_IN_PRO.monthly.MYR ?? 0, USD: ALL_IN_PRO.monthly.USD ?? 0 }, yearly: { MYR: ALL_IN_PRO.yearly.MYR ?? 0, USD: ALL_IN_PRO.yearly.USD ?? 0 } },
  limits: { freeTables: FREE_PLAN.maxTables, freeHistoryDays: FREE_PLAN.reportHistoryDays, freePopups: FREE_PLAN.popups },
  trials: { addonDays: TRIAL_DAYS, proDays: PRO_TRIAL_DAYS },
  founding: { slots: FOUNDING_OFFER.slots, discountPct: FOUNDING_OFFER.discountBp / 100 },
};

/** Stored value → settings: anything missing or invalid falls back to the defaults, piece by piece. */
export function readPlanSettings(raw: unknown): PlanSettings {
  const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const d = DEFAULT_PLAN_SETTINGS;
  const part = <K extends keyof PlanSettings>(k: K): PlanSettings[K] => {
    const p = planSettingsSchema.shape[k].safeParse(obj[k]);
    return p.success ? (p.data as PlanSettings[K]) : d[k];
  };
  const addons = part("addons");
  return {
    addons: Object.fromEntries(ADDON_IDS.map((id) => [id, addons[id] ?? d.addons[id]])),
    pro: part("pro"),
    limits: part("limits"),
    trials: part("trials"),
    founding: part("founding"),
  };
}

/** Which add-on unlocks each locked feature when plans are enforced. */
export const FEATURE_ADDON = {
  pickup: "takeaway",
  vouchers: "crm_vouchers",
  birthdays: "crm_vouchers",
  staff: "staff_management",
  popups: "crm_vouchers",
} as const satisfies Record<string, AddonId>;
export type LockedFeature = keyof typeof FEATURE_ADDON;

/** Add-ons that stay paid even in pilot mode (same rule as the database). */
export const ALWAYS_PAID: readonly AddonId[] = ["remove_branding", "custom_domain"];
