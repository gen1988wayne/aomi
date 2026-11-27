import { describe, expect, it } from "vitest";
import { minutesSince, newTicketIds, NEXT_STATUS, ticketsForScreen, type Ticket } from "./tickets";

const line = (name: string, categoryId: string | null) => ({ qty: 1, name, name_zh: "", options: [], note: "", categoryId });
const order = (id: string, status: Ticket["status"], createdAt: string, lines: Ticket["lines"]): Ticket => ({
  id, orderNo: id, tableLabel: "1", customerName: null, status, createdAt, lines,
});

const orders = [
  order("B", "new", "2026-11-27T10:05:00Z", [line("Latte", "drinks"), line("Nasi lemak", "food")]),
  order("A", "preparing", "2026-11-27T10:00:00Z", [line("Nasi lemak", "food")]),
  order("C", "served", "2026-11-27T09:00:00Z", [line("Latte", "drinks")]),
];

describe("ticketsForScreen", () => {
  it("all categories: every open order, oldest first, served hidden", () => {
    expect(ticketsForScreen(orders, null).map((t) => t.id)).toEqual(["A", "B"]);
  });
  it("bar screen: only drink lines; food-only orders hidden", () => {
    const bar = ticketsForScreen(orders, ["drinks"]);
    expect(bar.map((t) => [t.id, t.lines.map((l) => l.name)])).toEqual([["B", ["Latte"]]]);
  });
  it("lines without a category only show on all-category screens", () => {
    const o = [order("D", "new", "2026-11-27T10:00:00Z", [line("Custom", null)])];
    expect(ticketsForScreen(o, ["drinks"])).toEqual([]);
    expect(ticketsForScreen(o, null)).toHaveLength(1);
  });
});

describe("flow", () => {
  it("moves New → Preparing → Ready → Served", () => {
    expect(NEXT_STATUS.new).toBe("preparing");
    expect(NEXT_STATUS.preparing).toBe("ready");
    expect(NEXT_STATUS.ready).toBe("served");
    expect(NEXT_STATUS.served).toBeNull();
  });
  it("counts minutes", () => {
    expect(minutesSince("2026-11-27T10:00:00Z", Date.parse("2026-11-27T10:15:59Z"))).toBe(15);
    expect(minutesSince("2026-11-27T10:00:00Z", Date.parse("2026-11-27T09:00:00Z"))).toBe(0);
  });
  it("alerts once per new order, not on first load", () => {
    const t = ticketsForScreen(orders, null);
    expect(newTicketIds(null, t)).toEqual([]);
    expect(newTicketIds(new Set(["A"]), t)).toEqual(["B"]);
    expect(newTicketIds(new Set(["A", "B"]), t)).toEqual([]);
  });
});
