import { describe, expect, it } from "vitest";
import { FEATURES } from "./features";
import { matchStyle, presetFeatures } from "./presets";

describe("service styles", () => {
  it("every style sets every feature", () => {
    for (const s of ["simple", "table", "counter", "both"] as const) expect(Object.keys(presetFeatures(s)).sort()).toEqual([...FEATURES].sort());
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
