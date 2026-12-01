import { describe, expect, it } from "vitest";
import { percentOff } from "./promo";

describe("percentOff", () => {
  it("takes the rounded discount off", () => {
    expect(percentOff(990, 2000)).toBe(792); // 198 off
    expect(percentOff(1250, 1500)).toBe(1062); // 187.5 → 188 off
    expect(percentOff(5, 1000)).toBe(4); // 0.5 → 1 off
  });
  it("no discount or free items stay as they are", () => {
    expect(percentOff(990, 0)).toBe(990);
    expect(percentOff(0, 2000)).toBe(0);
  });
});
