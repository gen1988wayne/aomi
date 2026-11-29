"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { BILL_COLUMNS, toBillRow, type BillRow } from "@/modules/cashier/data";
import { cleanCounterName } from "@/modules/cashier/view";
import type { ShiftSummary } from "@/modules/cashier/shift";
import { optionGroupsSchema } from "@/modules/menu/menu";
import { MAX_EQUAL_SHARES } from "@/modules/money";
import { cartSchema, priceCart, type CartLine } from "@/modules/ordering/ordering";
import { getOutletContext } from "@/modules/tenancy/outlet";
import { can, type Permission } from "@/modules/tenancy/roles";

export type CashierResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string };

const uuid = z.uuid();
const reasonSchema = z.string().trim().min(1).max(80);
const noteSchema = z.string().trim().max(200).default("");
const pinSchema = z.string().regex(/^[0-9]{4,6}$/).nullable();

/** Approval-gated actions return "pinWrong" (as data, so the attempt is recorded) or nothing. */
function approved(data: unknown): CashierResult | null {
  return data === "pinWrong" ? { ok: false, error: "pinWrong" } : null;
}

async function guard(outletId: string, permission: Permission) {
  const ctx = await getOutletContext(outletId);
  if (!can(ctx.role, permission)) return null;
  return { ctx, db: (await createClient())! };
}

function fail(error: { code?: string; hint?: string | null } | null): CashierResult<never> {
  if (error?.code === "42501") return { ok: false, error: "notAllowed" };
  const hint = error?.hint ?? "";
  if (["state", "paid", "reason", "short", "method", "empty", "line", "qty", "pinRequired", "pinLocked", "noManagerPin", "shiftOpen", "shiftClosed", "amount", "shares"].includes(hint)) return { ok: false, error: hint };
  return { ok: false, error: "failed" };
}

const done = <T>(outletId: string, data?: T): CashierResult<T> => {
  revalidatePath(`/app/o/${outletId}/cashier`);
  return { ok: true, data };
};

/** Send new items to the kitchen as a new order on the table's bill. Prices come from the menu. */
export async function sendToKitchen(
  outletId: string,
  target: { tableId: string | null; label: string },
  cart: CartLine[],
  clientRef: string,
): Promise<CashierResult<{ orderNo: string }>> {
  const g = await guard(outletId, "orders.take");
  if (!g) return { ok: false, error: "notAllowed" };
  const parsed = cartSchema.safeParse(cart);
  const label = target.tableId ? null : cleanCounterName(target.label);
  if (!parsed.success || !uuid.safeParse(clientRef).success || (target.tableId && !uuid.safeParse(target.tableId).success) || (!target.tableId && !label)) {
    return { ok: false, error: "invalid" };
  }
  const ids = [...new Set(parsed.data.map((l) => l.itemId))];
  const { data: items } = await g.db.from("menu_items").select("id, price, sold_out, option_groups").eq("outlet_id", outletId).in("id", ids);
  const priced = priceCart(
    parsed.data,
    (items ?? []).map((i) => ({ id: i.id, price: i.price, soldOut: i.sold_out, optionGroups: optionGroupsSchema.catch([]).parse(i.option_groups) })),
  );
  if (!priced.ok) return { ok: false, error: priced.error === "soldOut" ? "soldOut" : "changed" };
  const admin = createAdminClient();
  if (!admin) return { ok: false, error: "failed" };
  const { data, error } = await admin.rpc("create_order_ref", {
    p_client_ref: clientRef,
    p_outlet: outletId,
    p_table: target.tableId,
    p_table_label: label,
    p_source: "pos",
    p_customer_name: target.tableId ? null : label,
    p_session: null,
    p_created_by: g.ctx.userId,
    p_lines: priced.lines,
  });
  if (error) return error.hint?.startsWith("soldout:") ? { ok: false, error: "soldOut" } : fail(error);
  return done(outletId, { orderNo: (data as { order_no: string }[])[0].order_no });
}

export async function removeLine(outletId: string, lineId: string, qty: number, reason: string, note: string, pin: string | null): Promise<CashierResult> {
  const g = await guard(outletId, "orders.cancel");
  if (!g) return { ok: false, error: "notAllowed" };
  if (!uuid.safeParse(lineId).success || !reasonSchema.safeParse(reason).success || !Number.isInteger(qty) || !pinSchema.safeParse(pin).success) return { ok: false, error: "invalid" };
  const { data, error } = await g.db.rpc("remove_order_line", { p_line: lineId, p_qty: qty, p_reason: reason, p_note: noteSchema.parse(note), p_pin: pin });
  return error ? fail(error) : (approved(data) ?? done(outletId));
}

export async function cancelOrder(outletId: string, orderId: string, reason: string, note: string, pin: string | null): Promise<CashierResult> {
  const g = await guard(outletId, "orders.cancel");
  if (!g) return { ok: false, error: "notAllowed" };
  if (!uuid.safeParse(orderId).success || !reasonSchema.safeParse(reason).success || !pinSchema.safeParse(pin).success) return { ok: false, error: "invalid" };
  const { data, error } = await g.db.rpc("cancel_order", { p_order: orderId, p_reason: reason, p_note: noteSchema.parse(note), p_pin: pin });
  return error ? fail(error) : (approved(data) ?? done(outletId));
}

export async function moveTable(outletId: string, fromLabel: string, to: { tableId: string | null; label: string }): Promise<CashierResult> {
  const g = await guard(outletId, "orders.take");
  if (!g) return { ok: false, error: "notAllowed" };
  const label = to.tableId ? null : cleanCounterName(to.label);
  if ((to.tableId && !uuid.safeParse(to.tableId).success) || (!to.tableId && !label)) return { ok: false, error: "invalid" };
  const { error } = await g.db.rpc("move_table", { p_outlet: outletId, p_from_label: fromLabel, p_to_table: to.tableId, p_to_label: label });
  return error ? fail(error) : done(outletId);
}

const qtySchema = z.number().int().min(1).max(1000);
const picksSchema = z
  .array(z.union([z.object({ lineId: z.uuid(), qty: qtySchema }), z.object({ orderRef: z.uuid(), position: z.number().int().min(1).max(1000), qty: qtySchema })]))
  .min(1)
  .max(200)
  .nullable();

/** Take payment for the whole bill (picks = null) or a split. Totals are computed by the database. */
export async function pay(
  outletId: string,
  tableLabel: string,
  picks: ({ lineId: string; qty: number } | { orderRef: string; position: number; qty: number })[] | null,
  methodId: string,
  cashReceived: number | null,
  clientRef: string,
  split: boolean,
): Promise<CashierResult<BillRow>> {
  const g = await guard(outletId, "payments.take");
  if (!g) return { ok: false, error: "notAllowed" };
  const p = picksSchema.safeParse(picks);
  if (!p.success || !uuid.safeParse(clientRef).success || !/^[a-z0-9_-]{1,40}$/.test(methodId) || (cashReceived !== null && (!Number.isSafeInteger(cashReceived) || cashReceived < 0))) {
    return { ok: false, error: "invalid" };
  }
  const { data: billId, error } = await g.db.rpc("pay_bill_ref", {
    p_client_ref: clientRef,
    p_outlet: outletId,
    p_table_label: tableLabel,
    p_picks: p.data,
    p_split: split,
    p_method: methodId,
    p_cash_received: cashReceived,
  });
  if (error) return fail(error);
  const { data: bill } = await g.db.from("bills").select(BILL_COLUMNS).eq("id", billId as string).single();
  return done(outletId, toBillRow(bill as Record<string, unknown>));
}

/** Split the whole table's bill equally; methodIds[i] is person i's payment. Returns one receipt per person. */
export async function payEqual(outletId: string, tableLabel: string, methodIds: string[], clientRef: string): Promise<CashierResult<BillRow[]>> {
  const g = await guard(outletId, "payments.take");
  if (!g) return { ok: false, error: "notAllowed" };
  if (
    !uuid.safeParse(clientRef).success ||
    !z.array(z.string().regex(/^[a-z0-9_-]{1,40}$/)).min(2).max(MAX_EQUAL_SHARES).safeParse(methodIds).success ||
    !z.string().min(1).max(60).safeParse(tableLabel).success
  ) {
    return { ok: false, error: "invalid" };
  }
  const { data: ids, error } = await g.db.rpc("pay_bill_equal", { p_client_ref: clientRef, p_outlet: outletId, p_table_label: tableLabel, p_methods: methodIds });
  if (error) return fail(error);
  const { data: rows } = await g.db.from("bills").select(BILL_COLUMNS).in("id", ids as string[]).order("share_no");
  return done(outletId, (rows ?? []).map((r) => toBillRow(r as Record<string, unknown>)));
}

export async function voidBill(outletId: string, billId: string, reason: string, note: string, pin: string | null): Promise<CashierResult> {
  const g = await guard(outletId, "payments.void");
  if (!g) return { ok: false, error: "notAllowed" };
  if (!uuid.safeParse(billId).success || !reasonSchema.safeParse(reason).success || !pinSchema.safeParse(pin).success) return { ok: false, error: "invalid" };
  const { data, error } = await g.db.rpc("void_bill", { p_bill: billId, p_reason: reason, p_note: noteSchema.parse(note), p_pin: pin });
  return error ? fail(error) : (approved(data) ?? done(outletId));
}

// ------------------------------------------------------------------ shifts
const amountSchema = z.number().int().min(0).max(100_000_000);

export async function openShift(outletId: string, openingCash: number): Promise<CashierResult> {
  const g = await guard(outletId, "payments.take");
  if (!g) return { ok: false, error: "notAllowed" };
  if (!amountSchema.safeParse(openingCash).success) return { ok: false, error: "invalid" };
  const { error } = await g.db.rpc("open_shift", { p_outlet: outletId, p_opening_cash: openingCash });
  return error ? fail(error.hint === "shiftOpen" ? { hint: "shiftOpen" } : error) : done(outletId);
}

export async function addCashMovement(outletId: string, shiftId: string, kind: "in" | "out", amount: number, reason: string): Promise<CashierResult> {
  const g = await guard(outletId, "payments.take");
  if (!g) return { ok: false, error: "notAllowed" };
  if (!uuid.safeParse(shiftId).success || (kind !== "in" && kind !== "out") || !amountSchema.min(1).safeParse(amount).success || !z.string().trim().min(1).max(120).safeParse(reason).success) {
    return { ok: false, error: "invalid" };
  }
  const { error } = await g.db.rpc("add_cash_movement", { p_shift: shiftId, p_kind: kind, p_amount: amount, p_reason: reason });
  return error ? fail(error) : done(outletId);
}

export async function closeShift(outletId: string, shiftId: string, counted: number, note: string): Promise<CashierResult<ShiftSummary>> {
  const g = await guard(outletId, "payments.take");
  if (!g) return { ok: false, error: "notAllowed" };
  if (!uuid.safeParse(shiftId).success || !amountSchema.safeParse(counted).success) return { ok: false, error: "invalid" };
  const { data, error } = await g.db.rpc("close_shift", { p_shift: shiftId, p_counted: counted, p_note: noteSchema.parse(note) });
  if (error) return fail(error);
  return done(outletId, data as ShiftSummary);
}

/** Staff handled a customer's "Call waiter" / "Request bill". */
export async function finishCall(outletId: string, callId: string): Promise<CashierResult> {
  const g = await guard(outletId, "orders.take");
  if (!g) return { ok: false, error: "notAllowed" };
  if (!uuid.safeParse(callId).success) return { ok: false, error: "invalid" };
  const { error } = await g.db.rpc("finish_table_call", { p_call: callId });
  return error ? fail(error) : done(outletId);
}
