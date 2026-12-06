import { describe, expect, it } from "vitest";
import { billsByTable, cleanCounterName, tableCard, tableGrid, type OpenOrder } from "./view";

const line = (unitPrice: number, qty: number) => ({ id: `${unitPrice}-${qty}`, name: "x", name_zh: "", options: [], note: "", unitPrice, qty });
const order = (id: string, label: string, status: OpenOrder["status"], at: string, lines = [line(990, 1)]): OpenOrder => ({
  id, orderNo: id, tableLabel: label, tableId: label === "Ali" ? null : `t${label}`, customerName: null, status, createdAt: at, source: "qr", lines,
});

describe("billsByTable", () => {
  const bills = billsByTable([
    order("Q2", "1", "served", "2026-11-27T10:10:00Z", [line(1290, 2)]),
    order("Q1", "1", "preparing", "2026-11-27T10:00:00Z", [line(990, 1), line(650, 2)]),
    order("C1", "Ali", "new", "2026-11-27T10:05:00Z"),
    order("Q3", "2", "new", "2026-11-27T10:06:00Z", []),
  ]);
  it("sums unpaid lines per table, oldest order first", () => {
    const t1 = bills.get("1")!;
    expect(t1.orders.map((o) => o.id)).toEqual(["Q1", "Q2"]);
    expect(t1.subtotal).toBe(990 + 1300 + 2580);
    expect(t1.itemCount).toBe(5);
    expect(t1.firstAt).toBe("2026-11-27T10:00:00Z");
  });
  it("shows the least advanced status", () => {
    expect(bills.get("1")!.status).toBe("preparing");
  });
  it("orders with nothing unpaid don't make a table busy", () => {
    expect(bills.has("2")).toBe(false);
  });
});

describe("tableGrid", () => {
  it("lists dining tables, then counter bills", () => {
    const bills = billsByTable([order("C1", "Ali", "new", "2026-11-27T10:05:00Z"), order("Q1", "2", "new", "2026-11-27T10:00:00Z")]);
    const g = tableGrid([{ id: "t1", label: "1" }, { id: "t2", label: "2" }], bills);
    expect(g.map((e) => [e.label, !!e.bill])).toEqual([["1", false], ["2", true], ["Ali", true]]);
  });
});

describe("cleanCounterName", () => {
  it("keeps names readable and short", () => {
    expect(cleanCounterName("  Takeaway  12 ")).toBe("Takeaway 12");
    expect(cleanCounterName("陈先生")).toBe("陈先生");
    expect(cleanCounterName("<script>")).toBe("script");
    expect(cleanCounterName("!!!")).toBeNull();
    expect(cleanCounterName("x".repeat(40))).toHaveLength(30);
  });
});

describe("tableCard", () => {
  const now = Date.parse("2026-12-06T10:30:00Z");
  const o = (id: string, status: OpenOrder["status"], at: string): OpenOrder => ({
    id, orderNo: id, tableLabel: "1", tableId: "t1", customerName: null, status, createdAt: at, source: "qr",
    lines: [{ id: id + "l", name: "Latte", name_zh: "", options: [], note: "", unitPrice: 1000, qty: 1 }],
  });
  it("free table, and a free table calling staff", () => {
    expect(tableCard(null, [], now)).toMatchObject({ look: "free", needsYou: false });
    expect(tableCard(null, [{ kind: "waiter" }], now)).toMatchObject({ look: "waiter", needsYou: true });
  });
  it("eating: counts new orders and waiting time of the oldest unfinished order", () => {
    const bill = billsByTable([o("a", "served", "2026-12-06T10:00:00Z"), o("b", "new", "2026-12-06T10:18:00Z"), o("c", "preparing", "2026-12-06T10:25:00Z")]).get("1")!;
    expect(tableCard(bill, [], now)).toEqual({ look: "busy", newCount: 1, steps: ["served", "new", "preparing"], seatedMin: 30, waitingMin: 12, needsYou: false });
  });
  it("ready beats eating; bill request beats ready; waiter call beats everything", () => {
    const bill = billsByTable([o("a", "ready", "2026-12-06T10:10:00Z")]).get("1")!;
    expect(tableCard(bill, [], now)).toMatchObject({ look: "ready", needsYou: true, waitingMin: null });
    expect(tableCard(bill, [{ kind: "bill" }], now).look).toBe("bill");
    expect(tableCard(bill, [{ kind: "bill" }, { kind: "waiter" }], now).look).toBe("waiter");
  });
});
