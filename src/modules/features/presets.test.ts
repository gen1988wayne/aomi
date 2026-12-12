import { describe, expect, it } from "vitest";
import { DEFAULT_OFF, FEATURES, type Features } from "./features";
import { matchStyle, presetFeatures } from "./presets";

describe("service styles", () => {
  it("every style sets every feature except the default-off extras", () => {
    const want = FEATURES.filter((f) => !DEFAULT_OFF.includes(f)).sort();
    for (const s of ["simple", "table", "counter", "both"] as const) expect(Object.keys(presetFeatures(s)).sort()).toEqual(want);
  });
  it("a style keeps the owner's 'staff confirm new QR orders' choice", () => {
    expect("confirmQr" in presetFeatures("table")).toBe(false);
    const owned: Features = { ...presetFeatures("table"), confirmQr: true };
    expect(matchStyle(owned)).toBe("table");
  });
  it("simple turns extras off; counter drops table tools only", () => {
    expect(Object.values(presetFeatures("simple")).every((v) => v === false)).toBe(true);
    const c = presetFeatures("counter");
    expect(c.callWaiter || c.splitByItem || c.moveTable).toBe(false);
    expect(c.members && c.feedback && c.shifts).toBe(true);
  });
  it("recognises the style back", () => {
    expect(matchStyle(presetFeatures("counter"))).toBe("counter");
    expect(matchStyle({ ...presetFeatures("table"), shifts: false })).toBeNull();
  });
});
