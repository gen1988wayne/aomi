import { describe, expect, it } from "vitest";
import { cleanFeatures, DEFAULT_OFF, FEATURE_GROUPS, FEATURES, readFeatures } from "./features";

describe("features", () => {
  it("are on by default, except the ones that add a step for staff", () => {
    for (const raw of [null, undefined, {}, [], "x", 3]) {
      const f = readFeatures(raw);
      for (const id of FEATURES) expect(f[id]).toBe(!DEFAULT_OFF.includes(id));
    }
    expect(readFeatures({}).confirmQr).toBe(false);
  });
  it("a default-off feature is on only when stored as true", () => {
    expect(readFeatures({ confirmQr: true }).confirmQr).toBe(true);
    expect(readFeatures({ confirmQr: "true" }).confirmQr).toBe(false);
    expect(cleanFeatures({ confirmQr: true }).confirmQr).toBe(true);
    expect(cleanFeatures({}).confirmQr).toBe(false);
  });
  it("only an explicit false switches one off", () => {
    const f = readFeatures({ callWaiter: false, splitEqual: 0, shifts: "false" });
    expect(f.callWaiter).toBe(false);
    expect(f.splitEqual).toBe(true);
    expect(f.shifts).toBe(true);
  });
  it("stores known features only", () => {
    expect(cleanFeatures({ moveTable: false, hack: false })).toEqual({ ...readFeatures({}), moveTable: false });
    expect(Object.keys(cleanFeatures({}))).toEqual([...FEATURES]);
  });
  it("every feature has a place in Settings", () => {
    expect([...FEATURE_GROUPS.customer, ...FEATURE_GROUPS.cashier].sort()).toEqual([...FEATURES].sort());
  });
});

import { customerLocale, readCustomerLanguages } from "./features";

describe("customer page languages", () => {
  it("offers every language when nothing is set", () => {
    expect(readCustomerLanguages({})).toEqual({ locales: ["en", "ms", "zh", "th", "id", "vi"], defaultLocale: "en" });
    expect(readCustomerLanguages({ locales: [] })).toEqual({ locales: ["en", "ms", "zh", "th", "id", "vi"], defaultLocale: "en" });
  });
  it("keeps only known languages in a fixed order, with a valid default", () => {
    expect(readCustomerLanguages({ locales: ["zh", "xx", "en"], defaultLocale: "zh" })).toEqual({ locales: ["en", "zh"], defaultLocale: "zh" });
    expect(readCustomerLanguages({ locales: ["ms"], defaultLocale: "en" })).toEqual({ locales: ["ms"], defaultLocale: "ms" });
  });
  it("uses the customer's choice only if the cafe offers it", () => {
    const langs = readCustomerLanguages({ locales: ["en", "zh"], defaultLocale: "zh" });
    expect(customerLocale(langs, "en")).toBe("en");
    expect(customerLocale(langs, "ms")).toBe("zh");
    expect(customerLocale(langs, undefined)).toBe("zh");
  });
});
