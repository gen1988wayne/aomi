/**
 * Cashier view model (pure): which tables are busy, what is on each bill.
 * A table's bill = the unpaid lines of its open (not cancelled) orders.
 */
import type { OrderStatus } from "@/modules/kitchen/tickets";

export type OpenLine = {
  id: string;
  name: string;
  name_zh: string;
  options: { group: string; choice: string; price: number }[];
  note: string;
  unitPrice: number;
  qty: number;
};

export type OpenOrder = {
  id: string;
  orderNo: string;
  tableLabel: string;
  tableId: string | null;
  customerName: string | null;
  status: OrderStatus;
  createdAt: string;
  source: "qr" | "pos" | "kiosk";
  /** Unpaid lines only. */
  lines: OpenLine[];
};

export type TableBill = {
  label: string;
  tableId: string | null;
  orders: OpenOrder[];
  subtotal: number;
  itemCount: number;
  firstAt: string;
  /** Least advanced status of its orders (what still needs doing). */
  status: OrderStatus;
};

const STATUS_ORDER: OrderStatus[] = ["new", "preparing", "ready", "served"];

export function billsByTable(orders: readonly OpenOrder[]): Map<string, TableBill> {
  const map = new Map<string, TableBill>();
  for (const o of [...orders].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    if (o.lines.length === 0) continue;
    const sub = o.lines.reduce((s, l) => s + l.unitPrice * l.qty, 0);
    const qty = o.lines.reduce((s, l) => s + l.qty, 0);
    const cur = map.get(o.tableLabel);
    if (!cur) {
      map.set(o.tableLabel, { label: o.tableLabel, tableId: o.tableId, orders: [o], subtotal: sub, itemCount: qty, firstAt: o.createdAt, status: o.status });
    } else {
      cur.orders.push(o);
      cur.subtotal += sub;
      cur.itemCount += qty;
      cur.tableId ??= o.tableId;
      if (STATUS_ORDER.indexOf(o.status) < STATUS_ORDER.indexOf(cur.status)) cur.status = o.status;
    }
  }
  return map;
}

export type GridEntry = { label: string; tableId: string | null; bill: TableBill | null };

/** Dining tables in their order, then counter/takeaway bills (oldest first). */
export function tableGrid(tables: readonly { id: string; label: string }[], bills: Map<string, TableBill>): GridEntry[] {
  const out: GridEntry[] = tables.map((t) => ({ label: t.label, tableId: t.id, bill: bills.get(t.label) ?? null }));
  const known = new Set(tables.map((t) => t.label));
  const extra = [...bills.values()].filter((b) => !known.has(b.label)).sort((a, b) => a.firstAt.localeCompare(b.firstAt));
  return [...out, ...extra.map((b) => ({ label: b.label, tableId: b.tableId, bill: b }))];
}

/** Counter/takeaway bill names: letters, numbers and spaces, up to 30 characters. */
export function cleanCounterName(raw: string): string | null {
  const v = raw.replace(/[^\p{L}\p{N} '&-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 30);
  return v || null;
}

/** What a table card shows first: a call beats the bill request beats food ready beats eating. */
export type TableLook = "free" | "busy" | "ready" | "bill" | "waiter";

export type TableCardInfo = {
  look: TableLook;
  /** Orders still waiting for the kitchen (status new). */
  newCount: number;
  /** One entry per order, oldest first (for the little status bar). */
  steps: OrderStatus[];
  /** Minutes since the first order. */
  seatedMin: number;
  /** Minutes the oldest unfinished (new / preparing) order has waited, or null. */
  waitingMin: number | null;
  /** The table needs staff: a call or food ready to serve. */
  needsYou: boolean;
};

/** Waiting this long (minutes) for food shows the time in red. */
export const LATE_MIN = 20;

export function tableCard(bill: TableBill | null, calls: readonly { kind: "waiter" | "bill" }[], nowMs: number): TableCardInfo {
  const mins = (iso: string) => Math.max(0, Math.floor((nowMs - Date.parse(iso)) / 60000));
  const waiter = calls.some((c) => c.kind === "waiter");
  const billCall = calls.some((c) => c.kind === "bill");
  if (!bill) {
    const look: TableLook = waiter ? "waiter" : billCall ? "bill" : "free";
    return { look, newCount: 0, steps: [], seatedMin: 0, waitingMin: null, needsYou: waiter || billCall };
  }
  const steps = bill.orders.map((o) => o.status);
  const unfinished = bill.orders.filter((o) => o.status === "new" || o.status === "preparing");
  const ready = steps.includes("ready");
  const look: TableLook = waiter ? "waiter" : billCall ? "bill" : ready ? "ready" : "busy";
  return {
    look,
    newCount: steps.filter((s) => s === "new").length,
    steps,
    seatedMin: mins(bill.firstAt),
    waitingMin: unfinished.length ? mins(unfinished[0].createdAt) : null,
    needsYou: waiter || billCall || ready,
  };
}
