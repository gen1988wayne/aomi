import { describe, expect, it } from "vitest";
import { AUTO_PRINT_OFF, enableAutoPrint, kitchenTicketLines, markPrinted, ticketsToPrint } from "./autoprint";
import type { Ticket } from "./tickets";

const ticket = (id: string, createdAt: string, over: Partial<Ticket> = {}): Ticket => ({
  id, orderNo: `Q${id}`, tableLabel: "3", customerName: null, status: "new", createdAt,
  lines: [{ qty: 2, name: "Nasi lemak", name_zh: "椰浆饭", options: [{ choice: "Extra sambal" }], note: "no peanuts", categoryId: null }],
  ...over,
});

describe("kitchen auto-print", () => {
  it("prints nothing while off", () => {
    expect(ticketsToPrint([ticket("1", "2026-11-29T10:00:00Z")], AUTO_PRINT_OFF)).toEqual([]);
  });

  it("only prints orders that came in after it was switched on, oldest first, once each", () => {
    let st = enableAutoPrint(new Date("2026-11-29T10:00:00Z"));
    const before = ticket("old", "2026-11-29T09:59:00Z");
    const a = ticket("a", "2026-11-29T10:05:00Z");
    const b = ticket("b", "2026-11-29T10:01:00Z");
    expect(ticketsToPrint([before, a, b], st).map((t) => t.id)).toEqual(["b", "a"]);
    st = markPrinted(st, ["b"], Date.parse("2026-11-29T10:06:00Z"));
    expect(ticketsToPrint([before, a, b], st).map((t) => t.id)).toEqual(["a"]);
    // already moved on (e.g. tablet was reloading) still prints if never printed
    expect(ticketsToPrint([{ ...a, status: "preparing" }], st).map((t) => t.id)).toEqual(["a"]);
  });

  it("forgets printed orders after a day and a half", () => {
    const st = markPrinted({ enabledAt: "2026-11-27T00:00:00Z", printed: { x: Date.parse("2026-11-27T00:00:00Z") } }, ["y"], Date.parse("2026-11-29T00:00:00Z"));
    expect(Object.keys(st.printed)).toEqual(["y"]);
  });

  it("lays out the ticket: table, order, items with options and notes", () => {
    const lines = kitchenTicketLines(ticket("7", "2026-11-29T10:00:00Z", { customerName: "Ali" }), { tableName: (l) => `Table ${l}`, screenName: "Kitchen", time: "6:00 PM" });
    expect(lines[0]).toMatchObject({ kind: "center", text: "Table 3", big: true });
    expect(lines).toContainEqual({ kind: "center", text: "Ali", bold: true });
    expect(lines).toContainEqual({ kind: "center", text: "Kitchen · Q7 · 6:00 PM", bold: true });
    expect(lines).toContainEqual({ kind: "pair", left: "2 x Nasi lemak 椰浆饭", right: "", bold: true, big: true });
    expect(lines).toContainEqual({ kind: "note", text: "Extra sambal" });
    expect(lines).toContainEqual({ kind: "note", text: "“no peanuts”" });
  });
});
