import { describe, expect, it } from "vitest";
import { DEFAULT_PLAN_SETTINGS } from "@/modules/plans/plans";
import { addonFromStripe, billingPrice, isBillingProduct, PAST_DUE_GRACE_DAYS } from "./billing";

const plans = DEFAULT_PLAN_SETTINGS;

describe("billingPrice", () => {
  it("All-in Pro monthly and yearly with the Pro trial", () => {
    expect(billingPrice(plans, "all_in_pro", "month", "MYR")).toEqual({ amount: 5900, trialDays: 30 });
    expect(billingPrice(plans, "all_in_pro", "year", "MYR")).toEqual({ amount: 59000, trialDays: 30 });
    expect(billingPrice(plans, "all_in_pro", "month", "USD")).toEqual({ amount: 1490, trialDays: 30 });
  });
  it("single add-ons: monthly only, 14-day trial; Pro-only add-ons not sold alone", () => {
    expect(billingPrice(plans, "unlimited_tables", "month", "MYR")).toEqual({ amount: 1500, trialDays: 14 });
    expect(billingPrice(plans, "unlimited_tables", "year", "MYR")).toBeNull();
    expect(billingPrice(plans, "crm_vouchers", "month", "MYR")).toBeNull();
  });
  it("follows AOMI Crew price changes", () => {
    const p = { ...plans, addons: { ...plans.addons, takeaway: { sold: true, monthly: { MYR: 1200, USD: 300 } } }, trials: { addonDays: 7, proDays: 0 } };
    expect(billingPrice(p, "takeaway", "month", "MYR")).toEqual({ amount: 1200, trialDays: 7 });
    expect(billingPrice(p, "all_in_pro", "month", "MYR")?.trialDays).toBe(0);
  });
  it("knows its products", () => {
    expect(isBillingProduct("all_in_pro")).toBe(true);
    expect(isBillingProduct("takeaway")).toBe(true);
    expect(isBillingProduct("free_coffee")).toBe(false);
  });
});

describe("addonFromStripe", () => {
  const end = Date.UTC(2027, 0, 2) / 1000;
  it("trial and active keep the period end", () => {
    expect(addonFromStripe("trialing", end, false)).toEqual({ status: "trialing", currentPeriodEnd: "2027-01-02T00:00:00.000Z", cancelAtPeriodEnd: false });
    expect(addonFromStripe("active", end, true)).toEqual({ status: "active", currentPeriodEnd: "2027-01-02T00:00:00.000Z", cancelAtPeriodEnd: true });
  });
  it("failed renewal: stays on for the grace days while Stripe retries", () => {
    const r = addonFromStripe("past_due", end, false)!;
    expect(r.status).toBe("active");
    expect(Date.parse(r.currentPeriodEnd!) - end * 1000).toBe(PAST_DUE_GRACE_DAYS * 86_400_000);
  });
  it("cancelled / unpaid switch it off; incomplete waits", () => {
    expect(addonFromStripe("canceled", end, true)?.status).toBe("cancelled");
    expect(addonFromStripe("unpaid", end, false)?.status).toBe("expired");
    expect(addonFromStripe("incomplete_expired", null, false)?.status).toBe("expired");
    expect(addonFromStripe("incomplete", end, false)).toBeNull();
  });
});
