"use server";
import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadKiosk } from "@/modules/kiosk/data";
import { cartSchema, type CartLine } from "@/modules/ordering/ordering";
import { priceCustomerCart } from "@/modules/ordering/public";

export type KioskOrderResult = { ok: true; orderNo: string } | { ok: false; error: "invalid" | "notFound" | "soldOut" | "changed" | "tooMany" | "failed"; itemId?: string };

/**
 * A customer orders on the kiosk: prices come from the server menu; the order
 * becomes a counter bill "K012 · Ali 🥡" that the cashier takes payment for.
 */
export async function placeKioskOrder(token: string, cart: CartLine[], name: string, takeaway: boolean): Promise<KioskOrderResult> {
  const parsed = cartSchema.safeParse(cart);
  if (!parsed.success) return { ok: false, error: "invalid" };
  const kiosk = await loadKiosk(token);
  const db = createAdminClient();
  if (!kiosk || !db) return { ok: false, error: "notFound" };
  const priced = await priceCustomerCart(kiosk.menu, parsed.data);
  if (!priced.ok) return { ok: false, error: priced.error, itemId: priced.itemId };
  const who = [name.replace(/\s+/g, " ").trim().slice(0, 24), takeaway ? "🥡" : "🍽"].filter(Boolean).join(" ");
  const { data, error } = await db.rpc("create_order", {
    p_outlet: kiosk.outletId,
    p_table: null,
    p_table_label: null,
    p_source: "kiosk",
    p_customer_name: who,
    p_session: randomUUID(),
    p_created_by: null,
    p_lines: priced.lines,
  });
  if (error) {
    if (error.hint === "rate") return { ok: false, error: "tooMany" };
    if (error.hint?.startsWith("soldout:")) return { ok: false, error: "soldOut", itemId: error.hint.slice(8) };
    if (error.hint === "item") return { ok: false, error: "changed" };
    return { ok: false, error: "failed" };
  }
  await db.from("kiosks").update({ last_seen_at: new Date().toISOString() }).eq("id", kiosk.id);
  return { ok: true, orderNo: (data as { order_no: string }[])[0].order_no };
}
