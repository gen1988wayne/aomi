/**
 * Kitchen auto-print: print each new order once on the kitchen screen's own
 * printer. Remembered on the tablet, so a reload doesn't print everything
 * again, and orders that arrived while the page was reloading still print.
 */
import type { Line } from "@/modules/printing/layout";
import type { Ticket } from "./tickets";

export type AutoPrintState = {
  /** Print orders created after this moment (when auto-print was switched on); null = off. */
  enabledAt: string | null;
  /** Order id → when it was printed (ms). */
  printed: Record<string, number>;
};

export const AUTO_PRINT_OFF: AutoPrintState = { enabledAt: null, printed: {} };
const KEEP_MS = 36 * 3600 * 1000;

/** Orders still to print, oldest first. */
export function ticketsToPrint(tickets: readonly Ticket[], state: AutoPrintState): Ticket[] {
  if (!state.enabledAt) return [];
  return tickets
    .filter((t) => t.createdAt >= state.enabledAt! && !state.printed[t.id])
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** Switch on: only orders from now on print (not the ones already on screen). */
export function enableAutoPrint(now: Date): AutoPrintState {
  return { enabledAt: now.toISOString(), printed: {} };
}

/** Record printed orders and forget ones older than a day and a half. */
export function markPrinted(state: AutoPrintState, ids: readonly string[], nowMs: number): AutoPrintState {
  const printed: Record<string, number> = {};
  for (const [id, at] of Object.entries(state.printed)) if (nowMs - at < KEEP_MS) printed[id] = at;
  for (const id of ids) printed[id] = nowMs;
  return { ...state, printed };
}

export type TicketPrintLabels = { tableName: (label: string) => string; screenName: string; time: string; reprint?: string };

/** One kitchen ticket: big table name, order no and time, then the items (this screen's only). */
export function kitchenTicketLines(t: Ticket, L: TicketPrintLabels): Line[] {
  return [
    { kind: "center", text: L.tableName(t.tableLabel), bold: true, big: true },
    ...(t.customerName ? [{ kind: "center", text: t.customerName, bold: true } as Line] : []),
    { kind: "center", text: `${L.screenName} · ${t.orderNo} · ${L.time}`, bold: true },
    ...(L.reprint ? [{ kind: "center", text: L.reprint, muted: true } as Line] : []),
    { kind: "rule" },
    ...t.lines.flatMap((l): Line[] => [
      { kind: "pair", left: `${l.qty} x ${l.name}${l.name_zh ? ` ${l.name_zh}` : ""}`, right: "", bold: true, big: true },
      ...(l.options.length ? [{ kind: "note", text: l.options.map((o) => o.choice).join(", ") } as Line] : []),
      ...(l.note ? [{ kind: "note", text: `“${l.note}”` } as Line] : []),
    ]),
    { kind: "rule" },
  ];
}
