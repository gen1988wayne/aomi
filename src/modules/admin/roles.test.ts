import { describe, expect, it } from "vitest";
import { addonInForce, adminCan, cleanPermissions, crewEmail, isCrewOnlyEmail, loginEmail } from "./roles";

describe("crew access", () => {
  it("founder can do everything, crew only what is ticked, nobody else manages the crew", () => {
    const founder = { isFounder: true, permissions: [] };
    const sales = { isFounder: false, permissions: ["view", "plans"] };
    expect(adminCan(founder, "crew")).toBe(true);
    expect(adminCan(founder, "pricing")).toBe(true);
    expect(adminCan(sales, "plans")).toBe(true);
    expect(adminCan(sales, "suspend")).toBe(false);
    expect(adminCan(sales, "crew")).toBe(false);
    expect(adminCan({ isFounder: false, permissions: [] }, "view")).toBe(true);
  });
  it("cleans permission lists", () => {
    expect(cleanPermissions(["notes", "hack", "plans"])).toEqual(["view", "plans", "notes"]);
  });
  it("crew ID or email in the login box", () => {
    expect(loginEmail(" Ali ")).toBe(crewEmail("ali"));
    expect(loginEmail("boss@leafylane.my")).toBe("boss@leafylane.my");
    expect(loginEmail("a b")).toBeNull();
    expect(loginEmail("x")).toBeNull();
    expect(isCrewOnlyEmail(crewEmail("ali"))).toBe(true);
    expect(isCrewOnlyEmail("ali@gmail.com")).toBe(false);
  });
  it("add-on in force", () => {
    const now = Date.parse("2026-12-01T00:00:00Z");
    expect(addonInForce({ status: "trialing", currentPeriodEnd: "2026-12-05T00:00:00Z" }, now)).toBe(true);
    expect(addonInForce({ status: "active", currentPeriodEnd: "2026-11-30T00:00:00Z" }, now)).toBe(false);
  });
});
