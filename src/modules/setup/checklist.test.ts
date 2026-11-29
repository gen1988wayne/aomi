import { describe, expect, it } from "vitest";
import { SETUP_STEPS, setupDone, setupProgress, type SetupFacts } from "./checklist";
import { findTopic } from "@/modules/help/topics";

const none: SetupFacts = { menuItems: 0, receiptDetails: false, taxesSet: false, qrOrders: 0, screenPaired: false, payments: 0 };

describe("setup checklist", () => {
  it("starts with nothing done", () => {
    expect(setupProgress(setupDone(none, false))).toEqual({ done: 0, total: 7, complete: false });
  });
  it("ticks steps from what is set up", () => {
    const d = setupDone({ ...none, menuItems: 12, qrOrders: 1, payments: 3 }, true);
    expect(d).toMatchObject({ menu: true, qr: true, payment: true, printer: true, receipt: false, taxes: false, kitchen: false });
    expect(setupProgress(d).done).toBe(4);
  });
  it("only steps that may not apply can be ticked by hand", () => {
    const d = setupDone(none, false, ["taxes", "kitchen", "printer", "menu", "payment"]);
    expect(d).toMatchObject({ taxes: true, kitchen: true, printer: true, menu: false, payment: false });
  });
  it("is complete when every step is done", () => {
    const all: SetupFacts = { menuItems: 1, receiptDetails: true, taxesSet: true, qrOrders: 1, screenPaired: true, payments: 1 };
    expect(setupProgress(setupDone(all, true)).complete).toBe(true);
  });
  it("every step links to a real help topic", () => {
    for (const s of SETUP_STEPS) expect(findTopic(s.help), s.id).not.toBeNull();
  });
});
