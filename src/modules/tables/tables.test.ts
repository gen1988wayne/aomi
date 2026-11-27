import { describe, expect, it } from "vitest";
import { cleanTableLabel, nextTableLabel, tableLink } from "./tables";

describe("tables", () => {
  it("next label follows the highest number", () => {
    expect(nextTableLabel([])).toBe("1");
    expect(nextTableLabel(["1", "2", "3"])).toBe("4");
    expect(nextTableLabel(["1", "Patio", "7"])).toBe("8");
    expect(nextTableLabel(["Bar", "Patio"])).toBe("1");
  });
  it("cleans labels", () => {
    expect(cleanTableLabel("  Patio   2 ")).toBe("Patio 2");
    expect(cleanTableLabel("   ")).toBeNull();
    expect(cleanTableLabel("x".repeat(21))).toBeNull();
  });
  it("builds customer links", () => {
    expect(tableLink("https://aomi.my/", "abc_-1")).toBe("https://aomi.my/t/abc_-1");
  });
});
