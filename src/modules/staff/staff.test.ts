import { describe, expect, it } from "vitest";
import { addStaffSchema, createdByBusiness, CREATED_BY_KEY } from "./staff";

const O = "11111111-1111-4111-8111-111111111111";

describe("addStaffSchema", () => {
  it("normalises and accepts a cashier for all outlets", () => {
    const r = addStaffSchema.parse({ name: " Ali ", email: " Ali@LeafyLane.my ", password: "12345678", role: "cashier", outletIds: null });
    expect(r).toEqual({ name: "Ali", email: "ali@leafylane.my", password: "12345678", role: "cashier", outletIds: null });
  });
  it("rejects owners, weak passwords, bad emails and empty outlet lists", () => {
    expect(addStaffSchema.safeParse({ name: "A", email: "a@b.my", password: "12345678", role: "owner", outletIds: null }).success).toBe(false);
    expect(addStaffSchema.safeParse({ name: "A", email: "a@b.my", password: "short", role: "cashier", outletIds: null }).error?.issues[0].message).toBe("weakPassword");
    expect(addStaffSchema.safeParse({ name: "A", email: "nope", password: "12345678", role: "cashier", outletIds: null }).error?.issues[0].message).toBe("emailInvalid");
    expect(addStaffSchema.safeParse({ name: "A", email: "a@b.my", password: "12345678", role: "cashier", outletIds: [] }).error?.issues[0].message).toBe("pickOutlet");
    expect(addStaffSchema.safeParse({ name: "", email: "a@b.my", password: "12345678", role: "cashier", outletIds: [O] }).error?.issues[0].message).toBe("nameRequired");
  });
});

describe("createdByBusiness", () => {
  it("only true for logins this business created", () => {
    expect(createdByBusiness({ [CREATED_BY_KEY]: "b1" }, "b1")).toBe(true);
    expect(createdByBusiness({ [CREATED_BY_KEY]: "b2" }, "b1")).toBe(false);
    expect(createdByBusiness({}, "b1")).toBe(false);
    expect(createdByBusiness(null, "b1")).toBe(false);
  });
});
