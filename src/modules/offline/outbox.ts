/**
 * Offline outbox (shared): actions the till queues while offline and replays
 * when back online. Each action has a client ref so replays are idempotent
 * (the database returns the first result for the same ref).
 *
 * Lines of an order that only exists in the outbox have local ids
 * "<orderRef>:<position>"; payments refer to them by orderRef + position.
 */
import { calcTotals, type BillTotals, type CurrencyCode, type TaxSettings } from "@/modules/money";
import type { CartLine, PricedLine } from "@/modules/ordering/ordering";
import type { OpenLine, OpenOrder } from "@/modules/cashier/view";

export type Pick = { lineId: string; qty: number } | { orderRef: string; position: number; qty: number };

export type OrderOp = {
  kind: "order";
  ref: string;
  at: string;
  target: { tableId: string | null; label: string };
  cart: CartLine[];
  /** Priced locally from the cached menu (display and kitchen ticket only; the server re-prices). */
  lines: (PricedLine & { name: string; name_zh: string })[];
};

export type PayOp = {
  kind: "pay";
  ref: string;
  at: string;
  tableLabel: string;
  picks: Pick[];
  split: boolean;
  methodId: string;
  isCash: boolean;
  cashReceived: number | null;
  /** What the offline receipt showed. The database recomputes on sync (same rules). */
  totals: BillTotals;
  receiptLines: { name: string; options: { choice: string }[]; unitPrice: number; qty: number }[];
  orderNos: string[];
};

export type KitchenMoveOp = { kind: "move"; ref: string; at: string; orderId: string; status: "new" | "preparing" | "ready" | "served" };

export type Op = (OrderOp | PayOp | KitchenMoveOp) & { error?: string };

export const LOCAL_PREFIX = "local:";
export const localLineId = (orderRef: string, position: number) => `${orderRef}:${position}`;
export const isLocalLine = (id: string) => /^[0-9a-f-]{36}:\d+$/.test(id);

/** Short reference printed on offline receipts until the real number is assigned. */
export const offlineRef = (ref: string) => `OFF-${ref.replace(/-/g, "").slice(0, 6).toUpperCase()}`;

/** Turn bill lines into payment picks (real line ids, or orderRef + position for offline orders). */
export function picksFor(lines: { id: string; qty: number }[]): Pick[] {
  return lines.map((l) => {
    if (isLocalLine(l.id)) {
      const [orderRef, pos] = l.id.split(":");
      return { orderRef, position: Number(pos), qty: l.qty };
    }
    return { lineId: l.id, qty: l.qty };
  });
}

/**
 * The till's view with queued actions applied: offline orders appear on their
 * table's bill; offline payments take their lines off the bill.
 */
export function applyOutbox(open: readonly OpenOrder[], ops: readonly Op[]): OpenOrder[] {
  let orders: OpenOrder[] = open.map((o) => ({ ...o, lines: o.lines.map((l) => ({ ...l })) }));
  for (const op of ops) {
    if (op.error) continue;
    if (op.kind === "order") {
      if (orders.some((o) => o.id === LOCAL_PREFIX + op.ref)) continue;
      orders.push({
        id: LOCAL_PREFIX + op.ref,
        orderNo: offlineRef(op.ref),
        tableLabel: op.target.label,
        tableId: op.target.tableId,
        customerName: op.target.tableId ? null : op.target.label,
        status: "new",
        createdAt: op.at,
        source: "pos",
        lines: op.lines.map(
          (l, i): OpenLine => ({ id: localLineId(op.ref, i + 1), name: l.name, name_zh: l.name_zh, options: l.options, note: l.note, unitPrice: l.unitPrice, qty: l.qty }),
        ),
      });
    } else if (op.kind === "pay") {
      for (const p of op.picks) {
        const id = "lineId" in p ? p.lineId : localLineId(p.orderRef, p.position);
        for (const o of orders) {
          const l = o.lines.find((x) => x.id === id);
          if (l) l.qty -= p.qty;
        }
      }
      orders = orders.map((o) => ({ ...o, lines: o.lines.filter((l) => l.qty > 0) }));
    }
  }
  return orders.filter((o) => o.lines.length > 0);
}

/** Local totals for an offline payment (same rules as the database). */
export function offlineTotals(lines: { unitPrice: number; qty: number }[], tax: TaxSettings, currency: CurrencyCode, isCash: boolean): BillTotals {
  return calcTotals(lines.reduce((s, l) => s + l.unitPrice * l.qty, 0), tax, currency, isCash);
}

/** Network failures (offline, server unreachable) keep an action queued; anything else is a real error. */
export function isNetworkError(e: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  const msg = e instanceof Error ? `${e.name} ${e.message}` : String(e);
  return /fetch|network|load failed|offline|ECONN|timeout/i.test(msg);
}
