import { describe, expect, it } from "vitest";
import { addonInForce, adminCan } from "./roles";

describe("admin roles", () => {
  it("viewer reads, support manages, super runs the team", () => {
    expect(adminCan("viewer", "view")).toBe(true);
    expect(adminCan("viewer", "manage")).toBe(false);
    expect(adminCan("support", "manage")).toBe(true);
    expect(adminCan("support", "team")).toBe(false);
    expect(adminCan("super", "team")).toBe(true);
  });
  it("add-on in force: active/trialing and not past its end date", () => {
    const now = Date.parse("2026-12-01T00:00:00Z");
    expect(
      addonInForce({ status: "active", currentPeriodEnd: null }, now),
    ).toBe(true);
    expect(
      addonInForce(
        { status: "trialing", currentPeriodEnd: "2026-12-05T00:00:00Z" },
        now,
      ),
    ).toBe(true);
    expect(
      addonInForce(
        { status: "trialing", currentPeriodEnd: "2026-11-30T00:00:00Z" },
        now,
      ),
    ).toBe(false);
    expect(
      addonInForce({ status: "cancelled", currentPeriodEnd: null }, now),
    ).toBe(false);
  });
});
