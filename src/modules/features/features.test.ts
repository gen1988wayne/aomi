import { describe, expect, it } from "vitest";
import { cleanFeatures, FEATURE_GROUPS, FEATURES, readFeatures } from "./features";

describe("features", () => {
  it("are all on by default", () => {
    for (const raw of [null, undefined, {}, [], "x", 3]) expect(Object.values(readFeatures(raw)).every(Boolean)).toBe(true);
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
