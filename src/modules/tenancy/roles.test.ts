import { describe, expect, it } from "vitest";
import { can, PERMISSIONS } from "./roles";

describe("roles", () => {
  it("owner can do everything", () => {
    for (const p of PERMISSIONS) expect(can("owner", p)).toBe(true);
  });
  it("only owners manage staff, billing and the business", () => {
    for (const r of ["manager", "cashier", "kitchen", "waiter"] as const) {
      expect(can(r, "staff.manage")).toBe(false);
      expect(can(r, "billing.manage")).toBe(false);
      expect(can(r, "business.delete")).toBe(false);
    }
  });
  it("kitchen only sees the kitchen", () => {
    expect(PERMISSIONS.filter((p) => can("kitchen", p))).toEqual(["kitchen.view"]);
  });
  it("cashier takes payments but cannot edit the menu or see reports", () => {
    expect(can("cashier", "payments.take")).toBe(true);
    expect(can("cashier", "menu.edit")).toBe(false);
    expect(can("cashier", "reports.view")).toBe(false);
  });
});
