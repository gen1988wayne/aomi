import "server-only";
import { loadCashierPickups, type CashierPickup } from "@/modules/pickup/data";
import { loadLowFeedback, type FeedbackRow } from "@/modules/feedback/data";
import { createClient } from "@/lib/supabase/server";
import { isCurrencyCode, type CurrencyCode, type TaxSettings } from "@/modules/money";
import type { OpenOrder } from "./view";
import type { ShiftSummary } from "./shift";
import { loadStaffNames } from "./staff-names";
import { readFeatures, type Features } from "@/modules/features/features";

export type PaymentMethod = { id: string; on: boolean; cash?: boolean; custom?: boolean; name?: string };

export type ReceiptInfo = {
  businessName: string;
  outletName: string;
  logoPath: string | null;
  companyRegNo: string | null;
  sstRegNo: string | null;
  /** SST, VAT, PB1… */
  taxName: string;
  address: string | null;
  phone: string | null;
  footer: string | null;
  showPoweredBy: boolean;
};

export type BillRow = {
  id: string;
  receiptNo: string;
  tableLabel: string;
  split: boolean;
  methodId: string;
  methodName: string;
  isCash: boolean;
  serviceBp: number;
  sstBp: number;
  subtotal: number;
  serviceCharge: number;
  sst: number;
  rounding: number;
  total: number;
  cashReceived: number | null;
  orderNos: string[];
  items: { name: string; name_zh: string; options: { choice: string }[]; unitPrice: number; qty: number }[];
  paidAt: string;
  voidedAt: string | null;
  /** Equal split: share number and number of people, else null. */
  shareNo: number | null;
  shareCount: number | null;
  /** Voucher discount (0 if none), its name, and points the member earned. */
  discount: number;
  voucherName: string | null;
  /** Manual discount's reason (null for a voucher or no discount). */
  discountReason: string | null;
  pointsEarned: number;
};

export type CancelledOrder = { id: string; orderNo: string; tableLabel: string; createdAt: string; reason: string; note: string; subtotal: number };
export type Removal = { id: string; name: string; qty: number; unitPrice: number; reason: string; note: string; removedAt: string };

/** A customer's "Call waiter" / "Request bill" waiting for staff. */
export type TableCall = { id: string; tableLabel: string; kind: "waiter" | "bill"; createdAt: string };

export type CashierData = {
  /** When the server built this (to compare with the copy saved on the tablet). */
  loadedAt: string;
  currency: CurrencyCode;
  timezone: string;
  tax: TaxSettings;
  methods: PaymentMethod[];
  tables: { id: string; label: string }[];
  open: OpenOrder[];
  paidToday: BillRow[];
  cancelledToday: CancelledOrder[];
  removedToday: Removal[];
  receipt: ReceiptInfo;
  /** The open shift with live figures, or null. */
  shift: ShiftSummary | null;
  /** Who is on the open shift (name), if known. */
  shiftStaff?: string | null;
  /** The last closed shift (for the handover hint at shift in). */
  lastShift?: { closedAt: string; counted: number | null; staff: string | null } | null;
  /** Waiting customer calls, oldest first. */
  calls: TableCall[];
  /** Optional features switched on for this outlet. */
  features: Features;
  /** Self-pickup orders waiting for the cashier (payment to check), oldest first. */
  pickups?: CashierPickup[];
  /** Cafe phones paired as QR scanners (the payment screen listens for their scans). */
  scannerPhones?: number;
  /** QR orders waiting for staff to accept them (Staff confirm new QR orders), oldest first. */
  qrWaiting?: QrWaiting[];
  /** Low customer ratings (1–2 stars) from the last 2 hours, to fix while they're still here. */
  lowFeedback?: FeedbackRow[];
};

export const BILL_COLUMNS =
  "id, receipt_no, table_label, split, method_id, method_name, is_cash, service_bp, sst_bp, subtotal, service_charge, sst, rounding, total, cash_received, order_nos, items, paid_at, voided_at, share_no, share_count, discount, voucher_name, discount_reason, points_earned";

export function toBillRow(b: Record<string, unknown>): BillRow {
  return {
    id: b.id as string,
    receiptNo: b.receipt_no as string,
    tableLabel: b.table_label as string,
    split: b.split as boolean,
    methodId: b.method_id as string,
    methodName: b.method_name as string,
    isCash: b.is_cash as boolean,
    serviceBp: b.service_bp as number,
    sstBp: b.sst_bp as number,
    subtotal: b.subtotal as number,
    serviceCharge: b.service_charge as number,
    sst: b.sst as number,
    rounding: b.rounding as number,
    total: b.total as number,
    cashReceived: b.cash_received as number | null,
    orderNos: b.order_nos as string[],
    items: b.items as BillRow["items"],
    paidAt: b.paid_at as string,
    voidedAt: b.voided_at as string | null,
    shareNo: (b.share_no as number | null) ?? null,
    shareCount: (b.share_count as number | null) ?? null,
    discount: (b.discount as number | undefined) ?? 0,
    voucherName: (b.voucher_name as string | null | undefined) ?? null,
    discountReason: (b.discount_reason as string | null | undefined) ?? null,
    pointsEarned: (b.points_earned as number | undefined) ?? 0,
  };
}

/** Start of "today" in the outlet's time zone, as an ISO timestamp. */
export function startOfToday(timeZone: string, now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })
    .formatToParts(now)
    .reduce<Record<string, string>>((a, p) => ((a[p.type] = p.value), a), {});
  const localAsUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  const offset = localAsUtc - Math.floor(now.getTime() / 1000) * 1000;
  return new Date(Date.UTC(+parts.year, +parts.month - 1, +parts.day) - offset).toISOString();
}

export async function loadCashier(outletId: string, businessName: string): Promise<CashierData> {
  const db = (await createClient())!;
  const { data: o, error } = await db
    .from("outlets")
    .select("name, currency, timezone, tax_name, sst_bp, service_charge_bp, cash_rounding, payment_methods, company_reg_no, sst_reg_no, address, phone, receipt_footer, logo_path, features")
    .eq("id", outletId)
    .single();
  if (error) throw error;
  const today = startOfToday(o.timezone);
  const since = new Date(Date.now() - 3 * 24 * 3600 * 1000).toISOString();
  const callsSince = new Date(Date.now() - 12 * 3600 * 1000).toISOString();
  const [tables, orders, bills, cancelled, removed, brand, openShift, calls, pickups, phones, lowFeedback, waiting] = await Promise.all([
    db.from("dining_tables").select("id, label").eq("outlet_id", outletId).order("sort"),
    db
      .from("orders")
      .select("id, order_no, table_label, table_id, customer_name, status, created_at, source, order_lines ( id, name, name_zh, options, note, unit_price, qty, bill_id, position )")
      .eq("outlet_id", outletId)
      .is("cancelled_at", null)
      .gte("created_at", since)
      .order("created_at"),
    db.from("bills").select(BILL_COLUMNS).eq("outlet_id", outletId).gte("paid_at", today).order("paid_at", { ascending: false }).order("receipt_no", { ascending: false }),
    db.from("orders").select("id, order_no, table_label, created_at, cancel_reason, cancel_note, subtotal").eq("outlet_id", outletId).gte("cancelled_at", today).order("cancelled_at", { ascending: false }),
    db.from("order_line_removals").select("id, name, qty, unit_price, reason, note, removed_at").eq("outlet_id", outletId).gte("removed_at", today).order("removed_at", { ascending: false }),
    db.rpc("has_addon", { p_outlet: outletId, p_addon: "remove_branding" }),
    db.from("shifts").select("id, staff_id").eq("outlet_id", outletId).is("closed_at", null).maybeSingle(),
    db.from("table_calls").select("id, table_label, kind, created_at").eq("outlet_id", outletId).is("done_at", null).gte("created_at", callsSince).order("created_at"),
    loadCashierPickups(db, outletId),
    db.from("scanner_devices").select("id", { count: "exact", head: true }).eq("outlet_id", outletId),
    loadLowFeedback(db, outletId),
    db.from("qr_pending").select("id, table_label, lines, subtotal, created_at").eq("outlet_id", outletId).is("decided_at", null).gte("created_at", callsSince).order("created_at"),
  ]);
  const qrWaiting = await toQrWaiting(db, waiting.data ?? []);
  const [shiftRes, lastRes] = await Promise.all([
    openShift.data ? db.rpc("shift_summary", { p_shift: openShift.data.id }) : Promise.resolve({ data: null }),
    db.from("shifts").select("closed_at, counted_cash, closed_staff_id, staff_id").eq("outlet_id", outletId).not("closed_at", "is", null).order("closed_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const shift = (shiftRes.data as ShiftSummary | null) ?? null;
  // Staff names for the shift banner and the handover hint.
  const nameOf = await loadStaffNames(db, [openShift.data?.staff_id, lastRes.data?.closed_staff_id ?? lastRes.data?.staff_id]);
  const shiftStaff = nameOf(openShift.data?.staff_id);
  const lastShift = lastRes.data ? { closedAt: lastRes.data.closed_at as string, counted: lastRes.data.counted_cash, staff: nameOf(lastRes.data.closed_staff_id ?? lastRes.data.staff_id) } : null;
  type L = { id: string; name: string; name_zh: string; options: OpenOrder["lines"][number]["options"]; note: string; unit_price: number; qty: number; bill_id: string | null; position: number };
  const open: OpenOrder[] = (orders.data ?? [])
    .map((r) => ({
      id: r.id,
      orderNo: r.order_no,
      tableLabel: r.table_label,
      tableId: r.table_id,
      customerName: r.customer_name,
      status: r.status,
      createdAt: r.created_at,
      source: r.source,
      lines: (r.order_lines as L[])
        .filter((l) => !l.bill_id)
        .sort((a, b) => a.position - b.position)
        .map((l) => ({ id: l.id, name: l.name, name_zh: l.name_zh, options: l.options ?? [], note: l.note, unitPrice: l.unit_price, qty: l.qty })),
    }))
    .filter((r) => r.lines.length > 0);
  return {
    loadedAt: new Date().toISOString(),
    currency: isCurrencyCode(o.currency) ? o.currency : "MYR",
    timezone: o.timezone,
    tax: { serviceChargeBp: o.service_charge_bp, sstBp: o.sst_bp, cashRounding: o.cash_rounding },
    methods: o.payment_methods as PaymentMethod[],
    tables: tables.data ?? [],
    open,
    paidToday: (bills.data ?? []).map(toBillRow),
    cancelledToday: (cancelled.data ?? []).map((c) => ({
      id: c.id, orderNo: c.order_no, tableLabel: c.table_label, createdAt: c.created_at, reason: c.cancel_reason ?? "", note: c.cancel_note ?? "", subtotal: c.subtotal,
    })),
    removedToday: (removed.data ?? []).map((r) => ({ id: r.id, name: r.name, qty: r.qty, unitPrice: r.unit_price, reason: r.reason, note: r.note, removedAt: r.removed_at })),
    receipt: {
      businessName,
      outletName: o.name,
      logoPath: o.logo_path,
      companyRegNo: o.company_reg_no,
      sstRegNo: o.sst_reg_no,
      taxName: o.tax_name || "SST",
      address: o.address,
      phone: o.phone,
      footer: o.receipt_footer,
      showPoweredBy: brand.data !== true,
    },
    shift,
    shiftStaff,
    lastShift,
    features: readFeatures(o.features),
    calls: (calls.data ?? []).map((c) => ({ id: c.id, tableLabel: c.table_label, kind: c.kind as TableCall["kind"], createdAt: c.created_at })),
    pickups,
    scannerPhones: phones.count ?? 0,
    qrWaiting,
    lowFeedback,
  };
}

export type QrWaiting = {
  id: string;
  tableLabel: string;
  subtotal: number;
  createdAt: string;
  lines: { name: string; qty: number; options: string[]; note: string }[];
};

/** Waiting QR orders with item names from the menu (the stored lines hold item ids). */
async function toQrWaiting(
  db: NonNullable<Awaited<ReturnType<typeof createClient>>>,
  rows: { id: string; table_label: string; lines: unknown; subtotal: number; created_at: string }[],
): Promise<QrWaiting[]> {
  if (!rows.length) return [];
  type Line = { itemId: string; qty: number; options?: { choice: string }[]; note?: string };
  const all = rows.flatMap((r) => (Array.isArray(r.lines) ? (r.lines as Line[]) : []));
  const ids = [...new Set(all.map((l) => l.itemId))];
  const { data: items } = await db.from("menu_items").select("id, name").in("id", ids);
  const names = new Map((items ?? []).map((i) => [i.id as string, i.name as string]));
  return rows.map((r) => ({
    id: r.id,
    tableLabel: r.table_label,
    subtotal: r.subtotal,
    createdAt: r.created_at,
    lines: (Array.isArray(r.lines) ? (r.lines as Line[]) : []).map((l) => ({
      name: names.get(l.itemId) ?? "?",
      qty: l.qty,
      options: (l.options ?? []).map((o) => o.choice),
      note: l.note ?? "",
    })),
  }));
}
