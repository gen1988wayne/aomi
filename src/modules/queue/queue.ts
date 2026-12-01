/**
 * Queue number display (browser-safe rules). Shared by AOMI products that
 * serve at a counter: anything with numbered orders and a kitchen status.
 */
export type QueueShow = "all" | "counter";
export const QUEUE_SHOWS: readonly QueueShow[] = ["all", "counter"];

/** A ready number stays on screen this long, then it's assumed collected. */
export const READY_MINUTES = 30;
/** How often the screen asks for new numbers (ms). */
export const QUEUE_POLL_MS = 4000;

export type QueueOrder = { orderNo: string; status: "new" | "preparing" | "ready" | "served"; tableId: string | null; statusChangedAt: string };
export type QueueBoard = { preparing: string[]; ready: string[] };

/**
 * Preparing: new and preparing orders, oldest first.
 * Ready: ready in the last READY_MINUTES, newest first (served orders leave).
 * "counter" leaves out table orders (they're served at the table).
 */
export function queueBoard(orders: readonly QueueOrder[], show: QueueShow, now = Date.now()): QueueBoard {
  const shown = orders.filter((o) => show === "all" || o.tableId === null);
  const at = (o: QueueOrder) => new Date(o.statusChangedAt).getTime();
  return {
    preparing: shown.filter((o) => o.status === "new" || o.status === "preparing").sort((a, b) => at(a) - at(b)).map((o) => o.orderNo),
    ready: shown
      .filter((o) => o.status === "ready" && now - at(o) <= READY_MINUTES * 60_000)
      .sort((a, b) => at(b) - at(a))
      .map((o) => o.orderNo),
  };
}

/** Numbers that just became ready (to ring the chime once for each). */
export function newlyReady(before: readonly string[], now: readonly string[]): string[] {
  const seen = new Set(before);
  return now.filter((n) => !seen.has(n));
}
