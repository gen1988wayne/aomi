import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { readCustomerLanguages, type CustomerLanguages } from "@/modules/features/features";
import { currencyOr, type CurrencyCode } from "@/modules/money";
import type { ReportBill } from "@/modules/reports/reports";
import { canRequest, invoiceCountry, lastRequestDay, monthRange, readSeller, type Buyer, type InvoiceCountry } from "./einvoice";
import type { InvoiceRequestRow } from "./exports";

export const BILL_COLS = "id, receipt_no, paid_at, table_label, split, method_id, method_name, subtotal, service_charge, sst, rounding, total, order_nos, items, voided_at, share_no, share_count, discount, voucher_name";

type BillRec = {
  receipt_no: string;
  paid_at: string;
  table_label: string;
  split: boolean;
  method_id: string;
  method_name: string;
  subtotal: number;
  service_charge: number;
  sst: number;
  rounding: number;
  total: number;
  order_nos: string[];
  items: unknown;
  voided_at: string | null;
  share_no: number | null;
  share_count: number | null;
  discount: number | null;
  voucher_name: string | null;
};

export function toReportBill(b: BillRec): ReportBill {
  const items = (b.items as { name: string; qty: number; unitPrice: number }[]) ?? [];
  return {
    receiptNo: b.receipt_no,
    paidAt: b.paid_at,
    tableLabel: b.table_label,
    split: b.split,
    methodId: b.method_id,
    methodName: b.method_name,
    subtotal: b.subtotal,
    discount: b.discount ?? 0,
    voucherName: b.voucher_name,
    serviceCharge: b.service_charge,
    sst: b.sst,
    rounding: b.rounding,
    total: b.total,
    orderNos: b.order_nos,
    // An equal-split share pays part of the whole table: describe it as that share.
    items: b.share_no && b.share_count ? [{ name: `Share ${b.share_no} of ${b.share_count}`, qty: 1, unitPrice: b.total }] : items.map((i) => ({ name: i.name, qty: i.qty, unitPrice: i.unitPrice })),
    voided: !!b.voided_at,
  };
}

/** One month of requests and receipts, for the owner's e-Invoice page (staff client: RLS limits it to owners and managers). */
export async function loadInvoiceMonth(db: SupabaseClient, outletId: string, timeZone: string, month: string): Promise<{ requests: InvoiceRequestRow[]; bills: ReportBill[] }> {
  const { from, to } = monthRange(month, timeZone);
  const [reqs, bills] = await Promise.all([
    db
      .from("invoice_requests")
      .select(`id, created_at, status, issued_ref, buyer, bills ( ${BILL_COLS} )`)
      .eq("outlet_id", outletId)
      .gte("created_at", from)
      .lt("created_at", to)
      .order("created_at", { ascending: false }),
    db.from("bills").select(BILL_COLS).eq("outlet_id", outletId).gte("paid_at", from).lt("paid_at", to).order("paid_at").limit(20000),
  ]);
  if (reqs.error) throw reqs.error;
  if (bills.error) throw bills.error;
  return {
    requests: (reqs.data ?? []).map((r) => ({
      id: r.id as string,
      createdAt: r.created_at as string,
      status: r.status === "issued" ? "issued" : "new",
      issuedRef: (r.issued_ref as string) ?? "",
      buyer: r.buyer as Buyer,
      bill: toReportBill(r.bills as unknown as BillRec),
    })),
    bills: (bills.data ?? []).map((b) => toReportBill(b as BillRec)),
  };
}

export type InvoiceReceipt = {
  billId: string;
  receiptNo: string;
  paidAt: string;
  total: number;
  currency: CurrencyCode;
  voided: boolean;
  outlet: { id: string; businessName: string; outletName: string; brandColor: string; logoPath: string | null; theme: "light" | "dark"; languages: CustomerLanguages; timezone: string; country: InvoiceCountry; sellerTin: string };
  /** Still inside the receipt's month. */
  open: boolean;
  lastDay: string;
  request: { status: "new" | "issued"; createdAt: string } | null;
};

/** The receipt behind a request link (null: unknown, switched off, no system for the currency, or suspended). */
export async function loadInvoiceReceipt(billId: string): Promise<InvoiceReceipt | null> {
  if (!/^[0-9a-f-]{36}$/i.test(billId)) return null;
  const db = createAdminClient();
  if (!db) return null;
  const { data: b } = await db
    .from("bills")
    .select("id, receipt_no, paid_at, total, currency, voided_at, outlets ( id, name, brand_color, logo_path, theme, features, timezone, einvoice_on, einvoice_seller, businesses ( name, suspended_at ) ), invoice_requests ( status, created_at )")
    .eq("id", billId)
    .maybeSingle();
  if (!b) return null;
  const o = b.outlets as unknown as { id: string; name: string; brand_color: string; logo_path: string | null; theme: string; features: unknown; timezone: string; einvoice_on: boolean; einvoice_seller: unknown; businesses: { name: string; suspended_at: string | null } };
  const country = invoiceCountry(b.currency);
  if (!o || !o.einvoice_on || !country || o.businesses.suspended_at) return null;
  const req = (Array.isArray(b.invoice_requests) ? b.invoice_requests[0] : b.invoice_requests) as { status: string; created_at: string } | null | undefined;
  return {
    billId: b.id,
    receiptNo: b.receipt_no,
    paidAt: b.paid_at,
    total: b.total,
    currency: currencyOr(b.currency),
    voided: !!b.voided_at,
    outlet: {
      id: o.id,
      businessName: o.businesses.name,
      outletName: o.name,
      brandColor: o.brand_color,
      logoPath: o.logo_path,
      theme: o.theme === "dark" ? "dark" : "light",
      languages: readCustomerLanguages(o.features),
      timezone: o.timezone,
      country,
      sellerTin: readSeller(o.einvoice_seller).tin,
    },
    open: canRequest(b.paid_at, o.timezone),
    lastDay: lastRequestDay(b.paid_at, o.timezone),
    request: req ? { status: req.status === "issued" ? "issued" : "new", createdAt: req.created_at } : null,
  };
}
