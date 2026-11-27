import { describe, expect, it } from "vitest";
import { safeNextPath } from "./safe-next";

describe("safeNextPath", () => {
  it("allows relative paths", () => {
    expect(safeNextPath("/app", "/")).toBe("/app");
    expect(safeNextPath("/onboarding?x=1", "/")).toBe("/onboarding?x=1");
  });
  it("blocks external redirects", () => {
    for (const bad of ["https://evil.com", "//evil.com", "/\\evil.com", "evil", "", null, undefined, 3]) {
      expect(safeNextPath(bad, "/app")).toBe("/app");
    }
  });
});
