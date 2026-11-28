import { describe, expect, it } from "vitest";
import { chartColor, contrast } from "./chart-color";

describe("chartColor", () => {
  it("uses the brand colour when it stands out", () => {
    expect(chartColor("#e2582b", "light")).toBe("#e2582b");
    expect(chartColor("#e2582b", "dark")).toBe("#e2582b");
  });
  it("falls back when the brand colour would disappear", () => {
    expect(chartColor("#1f1a17", "dark")).toBe("#a99f97");
    expect(chartColor("#fff8f0", "light")).toBe("#6f6760");
  });
  it("contrast basics", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 0);
    expect(contrast("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
  });
});
