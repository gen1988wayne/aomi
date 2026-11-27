/**
 * Ordering module: turn a cart (item ids + option picks) into priced order
 * lines using the menu as stored on the server. Shared by QR ordering and
 * the cashier. Prices from the browser are never used.
 */
import { z } from "zod";
import { priceSelection, type OptionGroup } from "@/modules/menu/menu";

export const MAX_LINES = 30;
export const MAX_QTY = 50;

export const cartLineSchema = z.object({
  itemId: z.uuid(),
  selection: z.array(z.array(z.number().int().min(0).max(100)).max(20)).max(10),
  qty: z.number().int().min(1).max(MAX_QTY),
  note: z.string().trim().max(120).default(""),
});
export const cartSchema = z.array(cartLineSchema).min(1).max(MAX_LINES);
export type CartLine = z.infer<typeof cartLineSchema>;

export type PricingItem = { id: string; price: number; soldOut: boolean; optionGroups: OptionGroup[] };

export type PricedLine = {
  itemId: string;
  qty: number;
  unitPrice: number;
  options: { group: string; choice: string; price: number }[];
  note: string;
};

export type PriceCartResult =
  | { ok: true; lines: PricedLine[]; subtotal: number }
  | { ok: false; error: "unknownItem" | "soldOut" | "invalidOptions"; itemId: string };

export function priceCart(cart: readonly CartLine[], menu: readonly PricingItem[]): PriceCartResult {
  const byId = new Map(menu.map((m) => [m.id, m]));
  const lines: PricedLine[] = [];
  for (const c of cart) {
    const item = byId.get(c.itemId);
    if (!item) return { ok: false, error: "unknownItem", itemId: c.itemId };
    if (item.soldOut) return { ok: false, error: "soldOut", itemId: c.itemId };
    const priced = priceSelection(item.price, item.optionGroups, c.selection);
    if (!priced.ok) return { ok: false, error: "invalidOptions", itemId: c.itemId };
    lines.push({ itemId: c.itemId, qty: c.qty, unitPrice: priced.unitPrice, options: priced.picked, note: c.note });
  }
  return { ok: true, lines, subtotal: lines.reduce((s, l) => s + l.unitPrice * l.qty, 0) };
}

/** Same item + same picks + same note → one line with the quantities added. */
export function mergeCartLine(cart: readonly CartLine[], line: CartLine): CartLine[] {
  const key = (l: CartLine) => `${l.itemId}|${JSON.stringify(l.selection.map((s) => [...s].sort((a, b) => a - b)))}|${l.note}`;
  const k = key(line);
  const i = cart.findIndex((l) => key(l) === k);
  if (i < 0) return [...cart, line];
  return cart.map((l, j) => (j === i ? { ...l, qty: Math.min(MAX_QTY, l.qty + line.qty) } : l));
}
