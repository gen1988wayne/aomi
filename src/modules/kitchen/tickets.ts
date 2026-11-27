/** Kitchen module: turn open orders into tickets for one screen. */

export type OrderStatus = "new" | "preparing" | "ready" | "served";
export const COLUMNS: readonly Exclude<OrderStatus, "served">[] = ["new", "preparing", "ready"];

export const NEXT_STATUS: Record<OrderStatus, OrderStatus | null> = {
  new: "preparing",
  preparing: "ready",
  ready: "served",
  served: null,
};

export type TicketLine = {
  qty: number;
  name: string;
  name_zh: string;
  options: { choice: string }[];
  note: string;
  categoryId: string | null;
};

export type Ticket = {
  id: string;
  orderNo: string;
  tableLabel: string;
  customerName: string | null;
  status: OrderStatus;
  createdAt: string;
  lines: TicketLine[];
};

/**
 * Keep only the lines this screen shows (null = all categories). Orders with
 * no matching lines are left out (e.g. a food-only order on the bar screen).
 * Oldest first, so the cook works top to bottom.
 */
export function ticketsForScreen(orders: readonly Ticket[], categoryIds: readonly string[] | null): Ticket[] {
  return orders
    .filter((o) => o.status !== "served")
    .map((o) => ({
      ...o,
      lines: categoryIds ? o.lines.filter((l) => l.categoryId !== null && categoryIds.includes(l.categoryId)) : o.lines,
    }))
    .filter((o) => o.lines.length > 0)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function minutesSince(iso: string, now: number): number {
  return Math.max(0, Math.floor((now - Date.parse(iso)) / 60000));
}

/** Tickets that appeared since the last refresh (to ring the alert once per new order). */
export function newTicketIds(prev: ReadonlySet<string> | null, tickets: readonly Ticket[]): string[] {
  if (!prev) return [];
  return tickets.filter((t) => t.status === "new" && !prev.has(t.id)).map((t) => t.id);
}
