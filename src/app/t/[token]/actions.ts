"use server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { cartSchema, priceCart, type CartLine } from "@/modules/ordering/ordering";
import { loadPublicTable } from "@/modules/ordering/public";

export type PlaceOrderResult =
  | { ok: true; orderNo: string }
  | { ok: false; error: "invalid" | "notFound" | "soldOut" | "changed" | "tooMany" | "failed"; itemId?: string };

/** Customer places an order from the table's QR page. Prices come from the server menu. */
export async function placeQrOrder(token: string, session: string, cart: CartLine[]): Promise<PlaceOrderResult> {
  const parsedCart = cartSchema.safeParse(cart);
  const parsedSession = z.uuid().safeParse(session);
  if (!parsedCart.success || !parsedSession.success) return { ok: false, error: "invalid" };
  const pub = await loadPublicTable(token);
  const db = createAdminClient();
  if (!pub || !db) return { ok: false, error: "notFound" };

  // Sold-out items are not in pub.items; look them up so the message can say "sold out".
  const ids = [...new Set(parsedCart.data.map((l) => l.itemId))];
  const { data: rows } = await db.from("menu_items").select("id, sold_out").eq("outlet_id", pub.outlet.id).in("id", ids);
  const soldOut = new Set((rows ?? []).filter((r) => r.sold_out).map((r) => r.id));
  const menu = [
    ...pub.items.map((i) => ({ id: i.id, price: i.price, soldOut: false, optionGroups: i.optionGroups })),
    ...[...soldOut].map((id) => ({ id, price: 0, soldOut: true, optionGroups: [] })),
  ];
  const priced = priceCart(parsedCart.data, menu);
  if (!priced.ok) {
    return { ok: false, error: priced.error === "soldOut" ? "soldOut" : "changed", itemId: priced.itemId };
  }
  const { data, error } = await db.rpc("create_order", {
    p_outlet: pub.outlet.id,
    p_table: pub.table.id,
    p_table_label: null,
    p_source: "qr",
    p_customer_name: null,
    p_session: parsedSession.data,
    p_created_by: null,
    p_lines: priced.lines,
  });
  if (error) {
    if (error.hint === "rate") return { ok: false, error: "tooMany" };
    if (error.hint?.startsWith("soldout:")) return { ok: false, error: "soldOut", itemId: error.hint.slice(8) };
    if (error.hint === "item") return { ok: false, error: "changed" };
    return { ok: false, error: "failed" };
  }
  const row = (data as { order_id: string; order_no: string }[])[0];
  return { ok: true, orderNo: row.order_no };
}

export type CallStaffResult = { ok: true } | { ok: false; error: "invalid" | "notFound" | "tooMany" | "failed" };

/** Customer taps "Call waiter" or "Request bill". Repeated taps reuse the waiting call. */
export async function callStaff(token: string, kind: "waiter" | "bill"): Promise<CallStaffResult> {
  if (kind !== "waiter" && kind !== "bill") return { ok: false, error: "invalid" };
  const pub = await loadPublicTable(token);
  const db = createAdminClient();
  if (!pub || !db) return { ok: false, error: "notFound" };
  if (!pub.outlet.features[kind === "waiter" ? "callWaiter" : "requestBill"]) return { ok: false, error: "invalid" };
  const { error } = await db.rpc("call_table", { p_table: pub.table.id, p_kind: kind });
  if (error) return { ok: false, error: error.hint === "rate" ? "tooMany" : "failed" };
  return { ok: true };
}
