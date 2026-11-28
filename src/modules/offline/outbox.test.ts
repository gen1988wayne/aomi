import { describe, expect, it } from "vitest";
import type { OpenOrder } from "@/modules/cashier/view";
import { applyOutbox, isLocalLine, isNetworkError, offlineRef, offlineTotals, picksFor, type Op } from "./outbox";

const REF = "11111111-1111-4111-8111-111111111111";
const open: OpenOrder[] = [
  {
    id: "o1", orderNo: "Q001", tableLabel: "1", tableId: "t1", customerName: null, status: "served", createdAt: "2026-11-28T03:00:00Z", source: "qr",
    lines: [{ id: "L1", name: "Latte", name_zh: "", options: [], note: "", unitPrice: 990, qty: 2 }],
  },
];
const orderOp: Op = {
  kind: "order", ref: REF, at: "2026-11-28T03:10:00Z", target: { tableId: "t1", label: "1" }, cart: [],
  lines: [
    { itemId: "i1", qty: 1, unitPrice: 650, options: [], note: "", name: "Toast", name_zh: "" },
    { itemId: "i2", qty: 2, unitPrice: 450, options: [], note: "", name: "Eggs", name_zh: "" },
  ],
};

describe("applyOutbox", () => {
  it("shows an offline order on its table", () => {
    const v = applyOutbox(open, [orderOp]);
    expect(v.map((o) => o.orderNo)).toEqual(["Q001", offlineRef(REF)]);
    expect(v[1].lines.map((l) => l.id)).toEqual([`${REF}:1`, `${REF}:2`]);
    expect(isLocalLine(v[1].lines[0].id)).toBe(true);
    expect(isLocalLine("L1")).toBe(false);
  });
  it("an offline payment takes exactly its lines off the bill", () => {
    const withOrder = applyOutbox(open, [orderOp]);
    const picks = picksFor(withOrder.flatMap((o) => o.lines));
    expect(picks).toEqual([{ lineId: "L1", qty: 2 }, { orderRef: REF, position: 1, qty: 1 }, { orderRef: REF, position: 2, qty: 2 }]);
    const pay: Op = { kind: "pay", ref: "p1", at: "", tableLabel: "1", picks, split: false, methodId: "cash", isCash: true, cashReceived: null,
      totals: { subtotal: 0, serviceCharge: 0, sst: 0, rounding: 0, total: 0 }, receiptLines: [], orderNos: [] };
    expect(applyOutbox(open, [orderOp, pay])).toEqual([]);
  });
  it("partial picks leave the rest; failed actions are ignored", () => {
    const pay: Op = { kind: "pay", ref: "p1", at: "", tableLabel: "1", picks: [{ lineId: "L1", qty: 1 }], split: true, methodId: "card", isCash: false, cashReceived: null,
      totals: { subtotal: 0, serviceCharge: 0, sst: 0, rounding: 0, total: 0 }, receiptLines: [], orderNos: [] };
    expect(applyOutbox(open, [pay])[0].lines[0].qty).toBe(1);
    expect(applyOutbox(open, [{ ...orderOp, error: "soldOut" }])).toHaveLength(1);
  });
  it("does not duplicate an order already returned by the server", () => {
    expect(applyOutbox(applyOutbox(open, [orderOp]), [orderOp])).toHaveLength(2);
  });
});

describe("helpers", () => {
  it("offline totals use the same money rules", () => {
    expect(offlineTotals([{ unitPrice: 2340, qty: 1 }], { serviceChargeBp: 1000, sstBp: 600, cashRounding: true }, "MYR", true).total).toBe(2730);
  });
  it("offline ref is short and stable", () => {
    expect(offlineRef(REF)).toBe("OFF-111111");
  });
  it("classifies network errors", () => {
    expect(isNetworkError(new TypeError("Failed to fetch"))).toBe(true);
    expect(isNetworkError(new Error("NetworkError when attempting to fetch resource."))).toBe(true);
    expect(isNetworkError(new Error("Invalid"))).toBe(false);
  });
});
