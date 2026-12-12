import { describe, expect, it } from "vitest";
import { EMPTY_DRAFT, isRunning, localDate, pick, runningPopups, seenKey, shouldShow, type Popup } from "./popups";

const base: Popup = { ...EMPTY_DRAFT, id: "p1", active: true, sort: 0, updatedAt: "2026-12-05T01:00:00Z", title: { ...EMPTY_DRAFT.title, en: "Hi", zh: "你好" } };
const mon10 = { day: 1, minutes: 600 };

describe("which pop-ups run now", () => {
  it("respects on/off and places", () => {
    expect(isRunning(base, "table", "2026-12-07", mon10)).toBe(true);
    expect(isRunning({ ...base, active: false }, "table", "2026-12-07", mon10)).toBe(false);
    expect(isRunning({ ...base, places: ["kiosk"] }, "table", "2026-12-07", mon10)).toBe(false);
  });
  it("respects start and end dates (inclusive)", () => {
    const p = { ...base, startsOn: "2026-12-07", endsOn: "2026-12-10" };
    expect(isRunning(p, "table", "2026-12-06", mon10)).toBe(false);
    expect(isRunning(p, "table", "2026-12-07", mon10)).toBe(true);
    expect(isRunning(p, "table", "2026-12-10", mon10)).toBe(true);
    expect(isRunning(p, "table", "2026-12-11", mon10)).toBe(false);
  });
  it("respects days and hours", () => {
    const p = { ...base, days: [1, 2], from: "09:00", to: "11:00" };
    expect(isRunning(p, "table", "2026-12-07", mon10)).toBe(true);
    expect(isRunning(p, "table", "2026-12-07", { day: 1, minutes: 700 })).toBe(false);
    expect(isRunning(p, "table", "2026-12-07", { day: 3, minutes: 600 })).toBe(false);
  });
  it("sorts by the owner's order", () => {
    const list = [{ ...base, id: "b", sort: 2 }, { ...base, id: "a", sort: 1 }, { ...base, id: "off", active: false }];
    expect(runningPopups(list, "table", "2026-12-07", mon10).map((p) => p.id)).toEqual(["a", "b"]);
  });
  it("local date follows the outlet's time zone", () => {
    expect(localDate(new Date("2026-12-05T17:00:00Z"), "Asia/Kuala_Lumpur")).toBe("2026-12-06");
    expect(localDate(new Date("2026-12-05T17:00:00Z"), "UTC")).toBe("2026-12-05");
  });
});

describe("how often a customer sees it", () => {
  const today = "2026-12-07";
  it("every visit", () => {
    const p = { ...base, frequency: "visit" as const };
    expect(shouldShow(p, { [seenKey(p)]: today }, today, false)).toBe(true);
    expect(shouldShow(p, {}, today, true)).toBe(false);
  });
  it("once a day", () => {
    const p = { ...base, frequency: "day" as const };
    expect(shouldShow(p, {}, today, false)).toBe(true);
    expect(shouldShow(p, { [seenKey(p)]: today }, today, false)).toBe(false);
    expect(shouldShow(p, { [seenKey(p)]: "2026-12-06" }, today, false)).toBe(true);
  });
  it("once only, but again after the owner edits it", () => {
    const p = { ...base, frequency: "once" as const };
    expect(shouldShow(p, { [seenKey(p)]: "2026-01-01" }, today, false)).toBe(false);
    expect(shouldShow({ ...p, updatedAt: "2026-12-06T00:00:00Z" }, { [seenKey(p)]: "2026-01-01" }, today, false)).toBe(true);
  });
});

describe("language", () => {
  it("falls back to English", () => {
    expect(pick(base.title, "zh")).toBe("你好");
    expect(pick(base.title, "ms")).toBe("Hi");
    expect(pick(base.title, "en")).toBe("Hi");
  });
});
