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

  it("blocks tricks browsers undo (hidden tab, newline, backslash, encoded slashes)", () => {
    for (const bad of ["/\t/evil.com", "/\n/evil.com", "/\r//evil.com", " //evil.com", "/\\evil.com", "/\\/evil.com", "\\\\evil.com", "javascript:alert(1)", "/ /evil.com"]) {
      const out = safeNextPath(bad, "/app");
      expect(new URL(out, "https://aomi.my").origin, JSON.stringify(bad)).toBe("https://aomi.my");
      expect(out).toBe("/app");
    }
    // Encoded slashes stay a harmless path on our own site.
    expect(new URL(safeNextPath("/%2F%2Fevil.com", "/app"), "https://aomi.my").origin).toBe("https://aomi.my");
  });

  it("keeps normal paths with their query", () => {
    expect(safeNextPath("/portal/o/abc/settings?s=plan", "/app")).toBe("/portal/o/abc/settings?s=plan");
    expect(safeNextPath("/app", "/x")).toBe("/app");
  });
});

