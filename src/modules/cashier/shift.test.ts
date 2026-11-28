import { describe, expect, it } from "vitest";
import { shiftReportLines, type ShiftLabels, type ShiftSummary } from "./shift";

const L: ShiftLabels = {
  title: "SHIFT REPORT", opened: "Opened", closed: "Closed", openingCash: "Opening cash", cashSales: "Cash sales", cashIn: "Cash in", cashOut: "Cash out",
  expected: "Expected", counted: "Counted", over: "Over", short: "Short", exact: "Exact", salesByMethod: "Sales by method", receipts: "Receipts", voids: "Voids", note: "Note",
  method: (id, name) => name || id,
};
const s: ShiftSummary = {
  id: "s", openedAt: "a", closedAt: "b", openingCash: 20000, cashSales: 1980, cashIn: 5000, cashOut: 1250, expectedCash: 25730, countedCash: 25500, difference: -230,
  methods: [{ methodId: "cash", methodName: "Cash", total: 1980, count: 1 }, { methodId: "card", methodName: "", total: 990, count: 1 }], receipts: 2, voids: 1, closeNote: "Two coins missing",
};

describe("shiftReportLines", () => {
  it("shows the cash sum, the count and the difference", () => {
    const txt = shiftReportLines(s, "Leafy Lane", "MYR", L, (x) => x).map((l) => (l.kind === "pair" ? `${l.left}=${l.right}` : l.kind === "rule" ? "---" : l.kind === "logo" ? "[logo]" : l.text));
    expect(txt).toEqual([
      "Leafy Lane", "SHIFT REPORT", "Opened=a", "Closed=b", "---",
      "Opening cash=200.00", "+ Cash sales=19.80", "+ Cash in=50.00", "− Cash out=12.50", "Expected (RM)=257.30", "Counted (RM)=255.00", "Short=2.30",
      "---", "Sales by method", "Cash (1)=19.80", "card (1)=9.90", "---", "Receipts=2", "Voids=1", "Note: Two coins missing",
    ]);
  });
  it("an open shift has no count yet", () => {
    const txt = shiftReportLines({ ...s, closedAt: null, countedCash: null, difference: null, closeNote: null }, "X", "MYR", L, (x) => x);
    expect(txt.some((l) => l.kind === "pair" && (l.left.startsWith("Counted") || l.left === "Short"))).toBe(false);
  });
});
