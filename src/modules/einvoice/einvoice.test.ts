import { describe, expect, it } from "vitest";
import type { ReportBill } from "@/modules/reports/reports";
import {
  buyerFields,
  padBranch,
  consolidatedReminder,
  canRequest,
  cleanBuyer,
  cleanSeller,
  consolidatedDueDay,
  consolidatedRows,
  invoiceCountry,
  lastRequestDay,
  localMonth,
  monthRange,
  myBuyerTin,
  recentMonths,
  requestRows,
  validThaiTaxId,
  amountExclTax,
  type Buyer,
} from ".";

const KL = "Asia/Kuala_Lumpur";

describe("country", () => {
  it("follows the outlet currency", () => {
    expect(invoiceCountry("MYR")).toBe("MY");
    expect(invoiceCountry("THB")).toBe("TH");
    expect(invoiceCountry("VND")).toBe("VN");
    expect(invoiceCountry("IDR")).toBeNull();
    expect(invoiceCountry("USD")).toBeNull();
  });
});

describe("Malaysia buyer (LHDN)", () => {
  const person = { type: "individual", name: " Ali  bin Abu ", idType: "NRIC", idNo: "900101-14-5678", email: "ALI@Mail.com", phone: "012-345 6789", address: "1 Jalan Ampang", postcode: "50450", city: "Kuala Lumpur", state: "14" };

  it("accepts an individual without TIN and tidies the input", () => {
    const r = cleanBuyer("MY", person);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.buyer).toMatchObject({ name: "Ali bin Abu", idNo: "900101145678", email: "ali@mail.com", phone: "0123456789", tin: "" });
    expect(myBuyerTin(r.buyer)).toBe("EI00000000010");
  });

  it("needs TIN and BRN for a company", () => {
    const r = cleanBuyer("MY", { ...person, type: "company", name: "Kopi Sdn Bhd", idNo: "202001012345" });
    expect(r).toEqual({ ok: false, errors: { tin: "required" } });
    const ok = cleanBuyer("MY", { ...person, type: "company", name: "Kopi Sdn Bhd", tin: "c 2584563202", idNo: "202001012345", sstNo: "W10-1808-32000001" });
    expect(ok.ok && ok.buyer).toMatchObject({ tin: "C2584563202", idType: "BRN", sstNo: "W10-1808-32000001" });
  });

  it("checks formats", () => {
    const r = cleanBuyer("MY", { ...person, idNo: "12345", postcode: "123", state: "99", email: "nope", tin: "123" });
    expect(r).toEqual({ ok: false, errors: { idNo: "format", postcode: "format", state: "format", email: "format", tin: "format" } });
  });

  it("lists the right fields", () => {
    expect(buyerFields("MY", "individual").map((f) => f.key)).not.toContain("sstNo");
    expect(buyerFields("MY", "company").map((f) => f.key)).toContain("sstNo");
  });
});

describe("Thailand buyer (full tax invoice)", () => {
  it("checks the 13-digit tax ID", () => {
    expect(validThaiTaxId("0105536000313")).toBe(true);
    expect(validThaiTaxId("0105536000314")).toBe(false);
    expect(validThaiTaxId("12345")).toBe(false);
  });

  it("needs the branch for a company", () => {
    const base = { type: "company", name: "บริษัท กาแฟ จำกัด", tin: "0105536000313", address: "1 ถนนสุขุมวิท\nกรุงเทพฯ", postcode: "10110" };
    expect(cleanBuyer("TH", base)).toEqual({ ok: false, errors: { branch: "required" } });
    const r = cleanBuyer("TH", { ...base, branch: "00000" });
    expect(r.ok && r.buyer.address).toBe("1 ถนนสุขุมวิท\nกรุงเทพฯ");
  });
});

describe("Vietnam buyer (e-invoice)", () => {
  it("needs the tax code and address for a company", () => {
    expect(cleanBuyer("VN", { type: "company", name: "Công ty ABC", email: "a@b.vn" })).toEqual({ ok: false, errors: { tin: "required", address: "required" } });
    expect(cleanBuyer("VN", { type: "company", name: "Công ty ABC", email: "a@b.vn", tin: "0101234567-001", address: "Hà Nội" }).ok).toBe(true);
  });
  it("an individual needs only name and email", () => {
    expect(cleanBuyer("VN", { type: "individual", name: "Nguyễn Văn A", email: "a@b.vn", idNo: "079123456789" }).ok).toBe(true);
    expect(cleanBuyer("VN", { type: "individual", name: "Nguyễn Văn A", email: "a@b.vn", idNo: "123" })).toEqual({ ok: false, errors: { idNo: "format" } });
  });
});

describe("seller", () => {
  it("MY needs TIN, MSIC and activity", () => {
    expect(cleanSeller("MY", {})).toEqual({ ok: false, errors: { tin: "required", msic: "required", activity: "required" } });
    const r = cleanSeller("MY", { tin: "c2584563202", msic: "56101", activity: "Restaurant", branch: "x" });
    expect(r).toEqual({ ok: true, seller: { tin: "C2584563202", msic: "56101", activity: "Restaurant", branch: "" } });
  });
  it("TH defaults to head office", () => {
    expect(cleanSeller("TH", { tin: "0105536000313" })).toEqual({ ok: true, seller: { tin: "0105536000313", msic: "", activity: "", branch: "00000" } });
  });
  it("VN checks the MST", () => {
    expect(cleanSeller("VN", { tin: "12" })).toEqual({ ok: false, errors: { tin: "format" } });
  });
});

describe("months", () => {
  it("uses the outlet's local month", () => {
    // 30 Nov 17:00 UTC = 1 Dec 01:00 in KL.
    expect(localMonth("2026-11-30T17:00:00Z", KL)).toBe("2026-12");
    expect(canRequest("2026-11-30T17:00:00Z", KL, new Date("2026-12-31T15:59:00Z"))).toBe(true);
    expect(canRequest("2026-11-30T17:00:00Z", KL, new Date("2026-12-31T16:00:00Z"))).toBe(false);
    expect(lastRequestDay("2026-02-10T04:00:00Z", KL)).toBe("2026-02-28");
    expect(consolidatedDueDay("2026-12")).toBe("2027-01-07");
  });
  it("gives the month's range in UTC", () => {
    expect(monthRange("2026-12", KL)).toEqual({ from: "2026-11-30T16:00:00.000Z", to: "2026-12-31T16:00:00.000Z" });
    expect(monthRange("2026-07", "Asia/Bangkok").from).toBe("2026-06-30T17:00:00.000Z");
  });
  it("lists recent months", () => {
    expect(recentMonths(KL, 3, new Date("2026-01-15T00:00:00Z"))).toEqual(["2026-01", "2025-12", "2025-11"]);
  });
});

const bill = (no: string, total: number, extra: Partial<ReportBill> = {}): ReportBill => ({
  receiptNo: no,
  paidAt: "2026-12-05T04:00:00Z",
  tableLabel: "1",
  split: false,
  methodId: "cash",
  methodName: "Cash",
  subtotal: total,
  serviceCharge: 0,
  sst: 0,
  rounding: 0,
  total,
  orderNos: ["001"],
  items: [{ name: "Latte", qty: 2, unitPrice: total / 2 }],
  voided: false,
  ...extra,
});

describe("exports", () => {
  it("consolidates the other receipts of the month", () => {
    const bills = [
      bill("261205-001", 2730, { sst: 154, serviceCharge: 234, subtotal: 2340, rounding: 2 }),
      bill("261205-002", 1000),
      bill("261205-003", 1000, { voided: true }),
      bill("261205-004", 1_200_000),
    ];
    const c = consolidatedRows(bills, new Set(["261205-002"]), KL, "MYR");
    expect(c.count).toBe(1);
    expect(c.rows[1]).toEqual(["004", "Receipt 261205-001", "2026-12-05", "261205-001", 1, "25.74", "1.54", "0.02", "27.30", "EI00000000010", "General Public", "NA", "NA", "NA"]);
    expect(c.tooLarge.map((b) => b.receiptNo)).toEqual(["261205-004"]);
    expect(c.total).toBe(2730);
    expect(amountExclTax(bills[0])).toBe(2574);
  });

  it("lists requests with the country's columns", () => {
    const buyer: Buyer = { type: "individual", name: "Ali", tin: "", idType: "NRIC", idNo: "900101145678", sstNo: "", email: "a@b.my", phone: "0123456789", address: "1 Jalan\nAmpang", postcode: "50450", city: "KL", state: "14", branch: "" };
    const rows = requestRows("MY", [{ id: "x", createdAt: "2026-12-06T04:00:00Z", status: "new", issuedRef: "", buyer, bill: bill("261205-002", 1000) }], KL, "MYR");
    expect(rows[0]).toContain("TIN");
    expect(rows[1]).toEqual(["2026-12-06", "261205-002", "2026-12-05", "individual", "Ali", "EI00000000010", "NRIC", "900101145678", "NA", "a@b.my", "0123456789", "1 Jalan, Ampang", "50450", "KL", "14", "W.P. Kuala Lumpur", "MYS", "2 x Latte", "10.00", "0.00", "0.00", "10.00", "new", ""]);
    const th = requestRows("TH", [{ id: "x", createdAt: "2026-12-06T04:00:00Z", status: "issued", issuedRef: "INV-1", buyer: { ...buyer, type: "company", tin: "0105536000313", branch: "00000" }, bill: bill("1", 10000) }], "Asia/Bangkok", "THB");
    expect(th[1]).toContain("00000 (Head office)");
  });
});

describe("Thai branch numbers", () => {
  it("pads short branch numbers to 5 digits", () => {
    expect(padBranch("0")).toBe("00000");
    expect(padBranch("12")).toBe("00012");
    expect(padBranch("00003")).toBe("00003");
    expect(padBranch("abc")).toBe("abc");
    const r = cleanBuyer("TH", { type: "company", name: "Siam Foods", tin: "0105536000313", branch: "1", address: "Bangkok", postcode: "10110" });
    expect(r.ok && r.buyer.branch).toBe("00001");
    const sel = cleanSeller("TH", { tin: "0105536000313", branch: "2" });
    expect(sel.ok && sel.seller.branch).toBe("00002");
  });
});

describe("consolidated reminder", () => {
  it("shows last month during the first 7 local days only", () => {
    expect(consolidatedReminder("Asia/Kuala_Lumpur", new Date("2027-01-06T20:00:00Z"))).toBe("2026-12"); // 7 Jan 04:00 MYT
    expect(consolidatedReminder("Asia/Kuala_Lumpur", new Date("2027-01-07T16:30:00Z"))).toBeNull(); // 8 Jan 00:30 MYT
    expect(consolidatedReminder("Asia/Kuala_Lumpur", new Date("2026-12-31T17:00:00Z"))).toBe("2026-12"); // 1 Jan 01:00 MYT
    expect(consolidatedReminder("Asia/Kuala_Lumpur", new Date("2026-12-15T04:00:00Z"))).toBeNull();
  });
});
