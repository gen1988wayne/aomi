import { describe, expect, it } from "vitest";
import { receiptLines, type ReceiptLabels } from "./layout";

const L: ReceiptLabels = {
  receipt: "RECEIPT", receiptSplit: "RECEIPT (SPLIT)", prebill: "BILL (NOT PAID)", voided: "VOIDED", offline: "OFFLINE", offlineNote: "Number given when online", receiptNo: "Receipt no.", table: "Table", date: "Date",
  orders: "Orders", subtotal: "Subtotal", service: (p) => `Service ${p}`, sst: (p) => `SST ${p}`, rounding: "Rounding", total: (s) => `TOTAL (${s})`,
  paidBy: "Paid by", cashReceived: "Cash", change: "Change", thanks: "Thank you!", poweredBy: "Powered by AOMI", sstNo: (n) => `SST ${n}`, tel: (p) => `Tel ${p}`,
  billSubtotal: "Bill subtotal", shareOf: (n, c) => `Share ${n} of ${c}`, voucher: (n) => `Voucher: ${n}`, discount: (r) => `Discount: ${r}`, pointsEarned: "Points earned",
};
const info = { businessName: "Leafy", logoPath: "x/y/z.png", companyRegNo: "2026 (1-A)", sstRegNo: null, address: "12 Jalan Telawi\n\nBangsar", phone: "03-1", footer: null, showPoweredBy: true };
const doc = {
  kind: "receipt" as const, receiptNo: "261128-003", tableName: "Ali", at: "", orderNos: ["C005"],
  lines: [{ name: "Kaya toast", options: [{ choice: "White" }], unitPrice: 650, qty: 1 }],
  subtotal: 650, serviceCharge: 65, serviceBp: 1000, sst: 43, sstBp: 600, rounding: 2, total: 760, methodName: "Cash", cashReceived: 1000,
};

describe("offline receipts", () => {
  it("are marked and explain the temporary number", () => {
    const lines = receiptLines({ ...doc, receiptNo: "OFF-1A2B3C", offline: true }, info, "MYR", L, "d");
    expect(lines.find((l) => l.kind === "center" && l.text.startsWith("RECEIPT"))).toMatchObject({ text: "RECEIPT · OFFLINE" });
    expect(lines.some((l) => l.kind === "note" && l.text === "Number given when online")).toBe(true);
  });
});

describe("member receipts", () => {
  it("show the voucher discount under the subtotal and the points earned", () => {
    const lines = receiptLines({ ...doc, subtotal: 10000, discount: 1000, voucherName: "10% off", pointsEarned: 104 }, info, "MYR", L, "d");
    const texts = lines.map((l) => (l.kind === "pair" ? `${l.left}=${l.right}` : l.kind));
    expect(texts.indexOf("Voucher: 10% off=-10.00")).toBe(texts.indexOf("Subtotal=100.00") + 1);
    expect(texts).toContain("Points earned=+104");
  });
  it("show a manual discount with its reason", () => {
    const lines = receiptLines({ ...doc, subtotal: 5000, discount: 500, voucherName: null, discountReason: "Staff meal" }, info, "MYR", L, "d");
    const texts = lines.map((l) => (l.kind === "pair" ? `${l.left}=${l.right}` : l.kind));
    expect(texts.indexOf("Discount: Staff meal=-5.00")).toBe(texts.indexOf("Subtotal=50.00") + 1);
  });
});

describe("equal-split receipts", () => {
  it("show the whole bill's items, then this person's share", () => {
    const lines = receiptLines({ ...doc, lines: [{ name: "Platter", options: [], unitPrice: 5000, qty: 2 }], subtotal: 3334, share: { no: 1, count: 3 } }, info, "MYR", L, "d");
    const texts = lines.map((l) => (l.kind === "pair" ? `${l.left}=${l.right}` : l.kind === "center" ? l.text : l.kind));
    const at = (t: string) => texts.indexOf(t);
    expect(at("2 x Platter=100.00")).toBeGreaterThan(0);
    expect(at("Bill subtotal=100.00")).toBeGreaterThan(at("2 x Platter=100.00"));
    expect(at("Share 1 of 3")).toBeGreaterThan(at("Bill subtotal=100.00"));
    expect(at("Subtotal=33.34")).toBeGreaterThan(at("Share 1 of 3"));
  });
});

describe("receiptLines", () => {
  it("has every receipt detail the brief requires, in order", () => {
    const lines = receiptLines(doc, info, "MYR", L, "28 Nov 2026, 1:34");
    const txt = lines.map((l) => (l.kind === "pair" ? `${l.left}=${l.right}` : l.kind === "rule" ? "---" : l.kind === "logo" ? "[logo]" : l.text));
    expect(txt).toEqual([
      "[logo]", "Leafy", "2026 (1-A)", "12 Jalan Telawi", "Bangsar", "Tel 03-1", "---", "RECEIPT",
      "Receipt no.=261128-003", "Table=Ali", "Date=28 Nov 2026, 1:34", "Orders=C005", "---",
      "1 x Kaya toast=6.50", "White", "---",
      "Subtotal=6.50", "Service 10%=0.65", "SST 6%=0.43", "Rounding=0.02", "TOTAL (RM)=7.60", "Paid by=Cash", "Cash=10.00", "Change=2.40", "---",
      "Thank you!", "Powered by AOMI",
    ]);
  });
  it("pre-bill has no payment lines; split and voided are marked", () => {
    const pre = receiptLines({ ...doc, kind: "prebill", receiptNo: undefined }, { ...info, logoPath: null }, "MYR", L, "d");
    expect(pre.some((l) => l.kind === "pair" && (l.left === "Paid by" || l.left === "Change"))).toBe(false);
    expect(pre.find((l) => l.kind === "center" && l.bold && !l.big)).toMatchObject({ text: "BILL (NOT PAID)" });
    const split = receiptLines({ ...doc, split: true, voided: true }, info, "MYR", L, "d");
    expect(split.find((l) => l.kind === "center" && l.text.startsWith("RECEIPT"))).toMatchObject({ text: "RECEIPT (SPLIT) · VOIDED" });
  });
});
