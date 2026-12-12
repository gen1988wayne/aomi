"use server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { cartSchema, type CartLine } from "@/modules/ordering/ordering";
import { loadPublicTable, priceCustomerCart } from "@/modules/ordering/public";

export type PlaceOrderResult =
  | { ok: true; orderNo: string; held?: false }
  /** Staff confirm new QR orders: this phone's first order waits for staff to accept it. */
  | { ok: true; orderNo: null; held: true }
  | { ok: false; error: "invalid" | "notFound" | "soldOut" | "changed" | "tooMany" | "failed" | "expired"; itemId?: string };

/** Customer places an order from the table's QR page. Prices come from the server menu. */
export async function placeQrOrder(token: string, session: string, cart: CartLine[]): Promise<PlaceOrderResult> {
  const parsedCart = cartSchema.safeParse(cart);
  const parsedSession = z.uuid().safeParse(session);
  if (!parsedCart.success || !parsedSession.success) return { ok: false, error: "invalid" };
  const pub = await loadPublicTable(token);
  const db = createAdminClient();
  if (!pub || !db) return { ok: false, error: "notFound" };
  // Timed QR ran out (or permanent QR codes are switched off): ask staff for a new one.
  if (pub.qr.expired) return { ok: false, error: "expired" };

  const priced = await priceCustomerCart(pub, parsedCart.data);
  if (!priced.ok) return { ok: false, error: priced.error, itemId: priced.itemId };
  if (pub.outlet.features.confirmQr) {
    const args = { p_outlet: pub.outlet.id, p_table: pub.table.id, p_session: parsedSession.data };
    const { data: wait, error: checkError } = await db.rpc("qr_order_needs_ok", args);
    if (checkError) return { ok: false, error: "failed" };
    if (wait) {
      const { error: holdError } = await db.rpc("hold_qr_order", { ...args, p_lines: priced.lines });
      if (holdError) return { ok: false, error: holdError.hint === "rate" ? "tooMany" : "failed" };
      return { ok: true, orderNo: null, held: true };
    }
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

export type CallStaffResult = { ok: true } | { ok: false; error: "invalid" | "notFound" | "tooMany" | "failed" | "expired" };

/** Customer taps "Call waiter" or "Request bill". Repeated taps reuse the waiting call. */
export async function callStaff(token: string, kind: "waiter" | "bill"): Promise<CallStaffResult> {
  if (kind !== "waiter" && kind !== "bill") return { ok: false, error: "invalid" };
  const pub = await loadPublicTable(token);
  const db = createAdminClient();
  if (!pub || !db) return { ok: false, error: "notFound" };
  if (pub.qr.expired) return { ok: false, error: "expired" };
  if (!pub.outlet.features[kind === "waiter" ? "callWaiter" : "requestBill"]) return { ok: false, error: "invalid" };
  const { error } = await db.rpc("call_table", { p_table: pub.table.id, p_kind: kind });
  if (error) return { ok: false, error: error.hint === "rate" ? "tooMany" : "failed" };
  return { ok: true };
}
