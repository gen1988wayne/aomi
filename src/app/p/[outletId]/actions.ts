"use server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { cartSchema, type CartLine } from "@/modules/ordering/ordering";
import { loadPublicMenu, priceCustomerCart } from "@/modules/ordering/public";
import { sniffImage, SNIFF_BYTES } from "@/modules/media/sniff";
import { RECEIPT_BUCKET } from "@/modules/pickup/data";
import { PICKUP_TIMES } from "@/modules/pickup/pickup";
import { pickupContext } from "@/modules/pickup/session";
import { allowRate, allowRateForIp } from "@/modules/security/rate-limit";
import { isLikelyBot } from "@/modules/security/bot-check";

export type PlacePickupResult =
  | { ok: true; pickupId: string; pickupNo: string; total: number }
  | { ok: false; error: "invalid" | "off" | "login" | "soldOut" | "changed" | "tooMany" | "busy" | "robot" | "failed"; itemId?: string };

/** Member places a pickup order; it waits for payment and the cashier's check. */
export async function placePickup(outletId: string, cart: CartLine[], pickupAt: string, note: string): Promise<PlacePickupResult> {
  const parsed = cartSchema.safeParse(cart);
  if (!parsed.success || !(PICKUP_TIMES as readonly string[]).includes(pickupAt)) return { ok: false, error: "invalid" };
  const ctx = await pickupContext(outletId);
  if (!ctx) return { ok: false, error: "off" };
  if (!ctx.memberId) return { ok: false, error: "login" };
  if (await isLikelyBot()) return { ok: false, error: "robot" };
  if (!(await allowRateForIp("pickupIp"))) return { ok: false, error: "busy" };
  const menu = await loadPublicMenu(ctx.outlet.outletId);
  const db = createAdminClient();
  if (!menu || !db) return { ok: false, error: "failed" };
  const priced = await priceCustomerCart(menu, parsed.data);
  if (!priced.ok) return { ok: false, error: priced.error, itemId: priced.itemId };
  const { data, error } = await db.rpc("place_pickup", {
    p_outlet: ctx.outlet.outletId,
    p_member: ctx.memberId,
    p_lines: priced.lines,
    p_pickup_at: pickupAt,
    p_note: String(note ?? "").slice(0, 120),
  });
  if (error) {
    if (error.hint === "tooMany") return { ok: false, error: "tooMany" };
    if (error.hint === "off") return { ok: false, error: "off" };
    if (error.hint === "member") return { ok: false, error: "login" };
    if (error.hint?.startsWith("soldout:")) return { ok: false, error: "soldOut", itemId: error.hint.slice(8) };
    if (error.hint === "item") return { ok: false, error: "changed" };
    return { ok: false, error: "failed" };
  }
  const row = (data as { pickup_id: string; pickup_no: string; total: number }[])[0];
  return { ok: true, pickupId: row.pickup_id, pickupNo: row.pickup_no, total: row.total };
}

export type PickupActionResult = { ok: true } | { ok: false; error: "invalid" | "off" | "login" | "tooBig" | "decided" | "busy" | "failed" };

const MAX_BYTES = 3 * 1024 * 1024;

/** Upload (or replace) the payment screenshot; the cashier is then alerted to check it. */
export async function uploadPickupReceipt(outletId: string, form: FormData): Promise<PickupActionResult> {
  const id = z.uuid().safeParse(form.get("pickupId"));
  const file = form.get("file");
  if (!id.success || !(file instanceof File) || file.size === 0) return { ok: false, error: "invalid" };
  if (file.size > MAX_BYTES) return { ok: false, error: "tooBig" };
  // Check what the file really is; never trust the type the phone says it is.
  const kind = sniffImage(new Uint8Array(await file.slice(0, SNIFF_BYTES).arrayBuffer()));
  if (!kind) return { ok: false, error: "invalid" };
  const ext = kind.ext;
  const ctx = await pickupContext(outletId);
  if (!ctx) return { ok: false, error: "off" };
  if (!ctx.memberId) return { ok: false, error: "login" };
  if (!(await allowRate("pickupUploadMember", ctx.memberId))) return { ok: false, error: "busy" };
  const db = createAdminClient();
  if (!db) return { ok: false, error: "failed" };
  const { data: p } = await db.from("pickup_orders").select("id, status").eq("id", id.data).eq("member_id", ctx.memberId).maybeSingle();
  if (!p) return { ok: false, error: "invalid" };
  if (p.status !== "waiting" && p.status !== "checking") return { ok: false, error: "decided" };
  const path = `${ctx.outlet.businessId}/${ctx.outlet.outletId}/pay-${id.data.slice(0, 8)}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
  const up = await db.storage.from(RECEIPT_BUCKET).upload(path, file, { contentType: kind.mime });
  if (up.error) return { ok: false, error: "failed" };
  const { data: old, error } = await db.rpc("attach_pickup_receipt", { p_pickup: id.data, p_member: ctx.memberId, p_path: path });
  if (error) {
    await db.storage.from(RECEIPT_BUCKET).remove([path]);
    return { ok: false, error: error.hint === "decided" ? "decided" : "failed" };
  }
  if (old) await db.storage.from(RECEIPT_BUCKET).remove([old as string]);
  return { ok: true };
}

/** Member cancels a pickup the cashier hasn't decided on yet. */
export async function cancelPickup(outletId: string, pickupId: string): Promise<PickupActionResult> {
  const id = z.uuid().safeParse(pickupId);
  if (!id.success) return { ok: false, error: "invalid" };
  const ctx = await pickupContext(outletId);
  if (!ctx) return { ok: false, error: "off" };
  if (!ctx.memberId) return { ok: false, error: "login" };
  const { error } = await createAdminClient()!.rpc("cancel_pickup", { p_pickup: id.data, p_member: ctx.memberId });
  return error ? { ok: false, error: error.hint === "decided" ? "decided" : "failed" } : { ok: true };
}
