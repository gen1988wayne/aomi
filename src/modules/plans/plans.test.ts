import { describe, expect, it } from "vitest";
import { DEFAULT_PLAN_SETTINGS, readPlanSettings } from "./plans";

describe("plan settings", () => {
  it("defaults match today's price list", () => {
    expect(DEFAULT_PLAN_SETTINGS.pro.monthly.MYR).toBe(5900);
    expect(DEFAULT_PLAN_SETTINGS.addons.crm_vouchers.sold).toBe(false);
    expect(DEFAULT_PLAN_SETTINGS.limits.freeTables).toBe(5);
  });
  it("keeps valid parts and falls back for broken ones", () => {
    const s = readPlanSettings({ pro: { monthly: { MYR: 4900, USD: 1290 }, yearly: { MYR: 49000, USD: 12900 } }, limits: { freeTables: -3 } });
    expect(s.pro.monthly.MYR).toBe(4900);
    expect(s.limits.freeTables).toBe(5);
    expect(readPlanSettings(null)).toEqual(DEFAULT_PLAN_SETTINGS);
  });
  it("adds new add-ons from the defaults", () => {
    const s = readPlanSettings({ addons: { takeaway: { sold: true, monthly: { MYR: 2000, USD: 500 } } } });
    expect(s.addons.takeaway.monthly.MYR).toBe(2000);
    expect(s.addons.unlimited_tables).toEqual(DEFAULT_PLAN_SETTINGS.addons.unlimited_tables);
  });
});
