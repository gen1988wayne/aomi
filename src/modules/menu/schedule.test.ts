import { describe, expect, it } from "vitest";
import { activePromotions, inWindow, localClock, menuNow, promotionFor, type Promotion } from "./schedule";

const promo = (p: Partial<Promotion>): Promotion => ({ id: "p", name: "Happy hour", name_ms: "", name_zh: "", name_th: "", name_id: "", name_vi: "", percentBp: 2000, categoryIds: null, days: [0, 1, 2, 3, 4, 5, 6], from: "15:00", to: "17:00", active: true, ...p });

describe("menu times", () => {
  it("reads the local clock", () => {
    // Tue 1 Dec 2026, 07:30 UTC = 15:30 in Kuala Lumpur
    expect(localClock(new Date("2026-12-01T07:30:00Z"), "Asia/Kuala_Lumpur")).toEqual({ day: 2, minutes: 15 * 60 + 30 });
  });
  it("same-day windows: start included, end not", () => {
    expect(inWindow([1, 2, 3, 4, 5], "15:00", "17:00", { day: 2, minutes: 900 })).toBe(true);
    expect(inWindow([1, 2, 3, 4, 5], "15:00", "17:00", { day: 2, minutes: 1020 })).toBe(false);
    expect(inWindow([1, 2, 3, 4, 5], "15:00", "17:00", { day: 6, minutes: 960 })).toBe(false);
    expect(inWindow(null, null, null, { day: 0, minutes: 0 })).toBe(true);
    expect(inWindow([0, 6], null, null, { day: 6, minutes: 600 })).toBe(true);
  });
  it("overnight windows belong to the day they start", () => {
    // Friday 22:00 – 02:00
    expect(inWindow([5], "22:00", "02:00", { day: 5, minutes: 23 * 60 })).toBe(true);
    expect(inWindow([5], "22:00", "02:00", { day: 6, minutes: 60 })).toBe(true); // Sat 01:00
    expect(inWindow([5], "22:00", "02:00", { day: 5, minutes: 60 })).toBe(false); // Fri 01:00 is Thursday night
  });
  it("biggest matching promotion wins; category limits apply", () => {
    const ps = [promo({ id: "a", percentBp: 1000 }), promo({ id: "b", percentBp: 2500, categoryIds: ["drinks"] }), promo({ id: "c", percentBp: 9000, active: false })];
    const now = { day: 2, minutes: 960 };
    expect(promotionFor(ps, "drinks", now)?.id).toBe("b");
    expect(promotionFor(ps, "food", now)?.id).toBe("a");
    expect(promotionFor(ps, "drinks", { day: 2, minutes: 600 })).toBeNull();
    expect(activePromotions(ps, now).map((p) => p.id)).toEqual(["a", "b"]);
  });
  it("menu now: breakfast hidden after 11, drinks 20% off in happy hour", () => {
    const m = menuNow(
      [{ id: "eggs", categoryId: "bf", price: 1200 }, { id: "latte", categoryId: "drinks", price: 990 }],
      [{ id: "bf", days: null, from: "07:00", to: "11:00" }, { id: "drinks", days: null, from: null, to: null }],
      [promo({ categoryIds: ["drinks"] })],
      { day: 2, minutes: 15 * 60 + 30 },
    );
    expect(m.get("eggs")).toMatchObject({ available: false, price: 1200 });
    expect(m.get("latte")).toMatchObject({ available: true, price: 792, basePrice: 990 });
  });
});
