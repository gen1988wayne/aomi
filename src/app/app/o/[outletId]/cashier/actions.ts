"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { BILL_COLUMNS, toBillRow, type BillRow } from "@/modules/cashier/data";
import { cleanCounterName } from "@/modules/cashier/view";
import { isValidManualDiscount, type ManualDiscount } from "@/modules/money";
import type { ShiftSummary } from "@/modules/cashier/shift";
import { optionGroupsSchema } from "@/modules/menu/menu";
import { MAX_EQUAL_SHARES } from "@/modules/money";
import { normalizePhone } from "@/modules/members/phone";
import { MEMBER_QR_PREFIX, VOUCHER_QR_PREFIX } from "@/modules/members/data";
import { cartSchema, priceCart, type CartLine } from "@/modules/ordering/ordering";
import { loadTiming, priceNow } from "@/modules/menu/timed";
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
  if (["state", "paid", "reason", "short", "method", "empty", "line", "qty", "pinRequired", "pinLocked", "noManagerPin", "shiftOpen", "shiftClosed", "amount", "shares", "voucherUnknown", "voucherUsed", "voucherExpired", "voucherOther", "memberUnknown", "minSpend", "oneDiscount"].includes(hint)) return { ok: false, error: hint };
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
  const [{ data: items }, timing] = await Promise.all([
    g.db.from("menu_items").select("id, category_id, price, sold_out, option_groups").eq("outlet_id", outletId).in("id", ids),
    loadTiming(g.db, outletId),
  ]);
  // Happy-hour prices apply at the cashier too (staff may still sell items outside their menu hours).
  const now = priceNow((items ?? []).map((i) => ({ id: i.id, categoryId: i.category_id, price: i.price })), timing);
  const priced = priceCart(
    parsed.data,
    (items ?? []).map((i) => ({ id: i.id, price: now.get(i.id)?.price ?? i.price, soldOut: i.sold_out, optionGroups: optionGroupsSchema.catch([]).parse(i.option_groups) })),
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
  // The café screen runs on the business login: a manager's PIN is always needed here.
  if (!pin) return { ok: false, error: "pinRequired" };
  const { data, error } = await g.db.rpc("remove_order_line", { p_line: lineId, p_qty: qty, p_reason: reason, p_note: noteSchema.parse(note), p_pin: pin });
  return error ? fail(error) : (approved(data) ?? done(outletId));
}

export async function cancelOrder(outletId: string, orderId: string, reason: string, note: string, pin: string | null): Promise<CashierResult> {
  const g = await guard(outletId, "orders.cancel");
  if (!g) return { ok: false, error: "notAllowed" };
  if (!uuid.safeParse(orderId).success || !reasonSchema.safeParse(reason).success || !pinSchema.safeParse(pin).success) return { ok: false, error: "invalid" };
  // The café screen runs on the business login: a manager's PIN is always needed here.
  if (!pin) return { ok: false, error: "pinRequired" };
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
  // The café screen runs on the business login: a manager's PIN is always needed here.
  if (!pin) return { ok: false, error: "pinRequired" };
  const { data, error } = await g.db.rpc("void_bill", { p_bill: billId, p_reason: reason, p_note: noteSchema.parse(note), p_pin: pin });
  return error ? fail(error) : (approved(data) ?? done(outletId));
}

// ------------------------------------------------------------------ shifts
const amountSchema = z.number().int().min(0).max(100_000_000);

/** Staff handled a customer's "Call waiter" / "Request bill". */
export async function finishCall(outletId: string, callId: string): Promise<CashierResult> {
  const g = await guard(outletId, "orders.take");
  if (!g) return { ok: false, error: "notAllowed" };
  if (!uuid.safeParse(callId).success) return { ok: false, error: "invalid" };
  const { error } = await g.db.rpc("finish_table_call", { p_call: callId });
  return error ? fail(error) : done(outletId);
}

// ------------------------------------------------------- QR orders waiting for staff

/** Accept a waiting QR order: it goes to the kitchen and onto the table's bill. */
export async function acceptQrOrder(outletId: string, pendingId: string): Promise<CashierResult<{ orderNo: string }>> {
  const g = await guard(outletId, "orders.take");
  if (!g) return { ok: false, error: "notAllowed" };
  if (!uuid.safeParse(pendingId).success) return { ok: false, error: "invalid" };
  const { data, error } = await g.db.rpc("accept_qr_order", { p_pending: pendingId });
  if (error) {
    if (error.hint?.startsWith("soldout:")) return { ok: false, error: "soldOut" };
    if (error.hint === "item") return { ok: false, error: "changed" };
    return fail(error);
  }
  return done(outletId, { orderNo: data as string });
}

/** Reject a waiting QR order (e.g. nobody is at that table). */
export async function rejectQrOrder(outletId: string, pendingId: string): Promise<CashierResult> {
  const g = await guard(outletId, "orders.take");
  if (!g) return { ok: false, error: "notAllowed" };
  if (!uuid.safeParse(pendingId).success) return { ok: false, error: "invalid" };
  const { error } = await g.db.rpc("reject_qr_order", { p_pending: pendingId });
  return error ? fail(error) : done(outletId);
}

// ----------------------------------------------------------------- members
export type MemberHit = {
  id: string;
  name: string;
  phone: string;
  points: number;
  stamps: number;
  /** Code of a scanned voucher, to apply straight away. */
  scannedCode: string | null;
  vouchers: { code: string; name: string; kind: "percent" | "amount"; value: number; minSpend: number; expiresAt: string }[];
  loyalty: { pointsOn: boolean; pointsPerUnit: number; stampsOn: boolean; stampsNeeded: number };
};

/** Find a member by phone number, or by a scanned member card / voucher QR (or typed voucher code). */
export async function findMember(outletId: string, query: string): Promise<CashierResult<MemberHit>> {
  const g = await guard(outletId, "payments.take");
  if (!g) return { ok: false, error: "notAllowed" };
  const q = String(query ?? "").trim();
  const biz = g.ctx.business.id;
  let memberId: string | null = null;
  let scannedCode: string | null = null;
  const voucherCode = q.startsWith(VOUCHER_QR_PREFIX) ? q.slice(VOUCHER_QR_PREFIX.length) : /^[A-HJ-NP-Z2-9]{8}$/i.test(q) ? q : null;
  if (voucherCode) {
    const { data } = await g.db.from("member_vouchers").select("member_id, code").eq("business_id", biz).eq("code", voucherCode.toUpperCase()).maybeSingle();
    if (!data) return { ok: false, error: "voucherUnknown" };
    memberId = data.member_id;
    scannedCode = data.code;
  } else {
    const phone = normalizePhone(q.startsWith(MEMBER_QR_PREFIX) ? q.slice(MEMBER_QR_PREFIX.length) : q);
    if (!phone) return { ok: false, error: "memberUnknown" };
    const { data } = await g.db.from("members").select("id").eq("business_id", biz).eq("phone", phone).maybeSingle();
    if (!data) return { ok: false, error: "memberUnknown" };
    memberId = data.id;
  }
  // Birthday vouchers are given the first time the member shows up in their birthday month.
  await createAdminClient()?.rpc("ensure_birthday_vouchers", { p_member: memberId });
  const [m, vouchers, loyalty] = await Promise.all([
    g.db.from("members").select("id, name, phone, points, stamps").eq("id", memberId!).single(),
    g.db
      .from("member_vouchers")
      .select("code, expires_at, vouchers ( name, kind, value, min_spend )")
      .eq("member_id", memberId!)
      .is("used_at", null)
      .gt("expires_at", new Date().toISOString())
      .order("expires_at"),
    g.db.from("loyalty_settings").select("points_on, points_per_unit, stamps_on, stamps_needed").eq("business_id", biz).maybeSingle(),
  ]);
  if (!m.data) return { ok: false, error: "memberUnknown" };
  type V = { name: string; kind: string; value: number; min_spend: number };
  const l = loyalty.data;
  return {
    ok: true,
    data: {
      ...m.data,
      scannedCode,
      vouchers: (vouchers.data ?? []).map((v) => {
        const x = v.vouchers as unknown as V;
        return { code: v.code, name: x.name, kind: x.kind === "percent" ? "percent" : "amount", value: x.value, minSpend: x.min_spend, expiresAt: v.expires_at };
      }),
      loyalty: l ? { pointsOn: l.points_on, pointsPerUnit: l.points_per_unit, stampsOn: l.stamps_on, stampsNeeded: l.stamps_needed } : { pointsOn: true, pointsPerUnit: 1, stampsOn: false, stampsNeeded: 10 },
    },
  };
}

export type TillDiscount = ManualDiscount & { reason: string; pin: string | null };

/**
 * Pay the whole table with a member (points, stamps), a voucher and/or a manual
 * discount (always with a manager PIN). Needs the internet.
 */
export async function payWithMember(
  outletId: string,
  tableLabel: string,
  picks: { lineId: string; qty: number }[],
  methodId: string,
  cashReceived: number | null,
  clientRef: string,
  memberId: string | null,
  voucherCode: string | null,
  discount: TillDiscount | null = null,
): Promise<CashierResult<BillRow>> {
  const g = await guard(outletId, "payments.take");
  if (!g) return { ok: false, error: "notAllowed" };
  const p = picksSchema.safeParse(picks);
  if (
    !p.success ||
    !uuid.safeParse(clientRef).success ||
    !/^[a-z0-9_-]{1,40}$/.test(methodId) ||
    (memberId !== null && !uuid.safeParse(memberId).success) ||
    (voucherCode !== null && !/^[A-HJ-NP-Z2-9]{8}$/i.test(voucherCode)) ||
    (!memberId && !voucherCode && !discount) ||
    (discount !== null &&
      (!isValidManualDiscount(discount) ||
        typeof discount.reason !== "string" ||
        !discount.reason.trim() ||
        discount.reason.length > 120 ||
        (discount.pin !== null && !/^[0-9]{4,6}$/.test(discount.pin)))) ||
    (cashReceived !== null && (!Number.isSafeInteger(cashReceived) || cashReceived < 0))
  ) {
    return { ok: false, error: "invalid" };
  }
  // Café screens run on the business login: a manual discount always needs a manager PIN (like voids).
  if (discount && !discount.pin) return { ok: false, error: "pinRequired" };
  const { data: billId, error } = await g.db.rpc("pay_bill_member", {
    p_client_ref: clientRef,
    p_outlet: outletId,
    p_table_label: tableLabel,
    p_picks: p.data,
    p_split: false,
    p_method: methodId,
    p_cash_received: cashReceived,
    p_member: memberId,
    p_voucher_code: voucherCode,
    p_disc_kind: discount?.kind ?? null,
    p_disc_value: discount?.value ?? null,
    p_disc_reason: discount?.reason.trim() ?? null,
    p_pin: discount?.pin ?? null,
  });
  if (error) return fail(error);
  // Wrong manager PIN: the database records the attempt and returns no bill.
  if (!billId) return { ok: false, error: "pinWrong" };
  const { data: bill } = await g.db.from("bills").select(BILL_COLUMNS).eq("id", billId as string).single();
  return done(outletId, toBillRow(bill as Record<string, unknown>));
}

// ------------------------------------------------------------------ self pickup

/** Payment screenshot checked: the order goes to the kitchen and the bill is recorded as paid. */
export async function acceptPickup(outletId: string, pickupId: string, methodId: string): Promise<CashierResult<BillRow>> {
  const g = await guard(outletId, "payments.take");
  if (!g) return { ok: false, error: "notAllowed" };
  if (!uuid.safeParse(pickupId).success || !/^[a-z0-9_-]{1,40}$/.test(methodId)) return { ok: false, error: "invalid" };
  const { data: billId, error } = await g.db.rpc("accept_pickup", { p_pickup: pickupId, p_method: methodId });
  if (error) {
    if (error.hint?.startsWith("soldout:")) return { ok: false, error: "pickupSoldOut" };
    if (error.hint === "decided") return { ok: false, error: "pickupDecided" };
    return fail(error);
  }
  const { data: bill } = await g.db.from("bills").select(BILL_COLUMNS).eq("id", billId as string).single();
  revalidatePath(`/app/o/${outletId}/cashier`);
  return bill ? { ok: true, data: toBillRow(bill) } : { ok: true };
}

/** Payment not OK: the customer sees the reason on their phone. */
export async function rejectPickup(outletId: string, pickupId: string, reason: string): Promise<CashierResult> {
  const g = await guard(outletId, "payments.take");
  if (!g) return { ok: false, error: "notAllowed" };
  const r = z.string().trim().min(1).max(120).safeParse(reason);
  if (!uuid.safeParse(pickupId).success || !r.success) return { ok: false, error: "invalid" };
  const { error } = await g.db.rpc("reject_pickup", { p_pickup: pickupId, p_reason: r.data });
  if (error) return error.hint === "decided" ? { ok: false, error: "pickupDecided" } : fail(error);
  revalidatePath(`/app/o/${outletId}/cashier`);
  return { ok: true };
}

// ------------------------------------------------------------------ scanner phones

/** Payment screen open: pick up a member card / voucher the cafe phone just scanned (or null). */
export async function takeScan(outletId: string): Promise<string | null> {
  const g = await guard(outletId, "payments.take");
  if (!g) return null;
  const { data } = await g.db.rpc("take_scan", { p_outlet: outletId });
  return typeof data === "string" ? data : null;
}

// ------------------------------------------------------------------ counter (staff PIN)
const pinOk = z.string().regex(/^[0-9]{4,6}$/);

/** Shift in: a team member's PIN + the counted opening cash. */
export async function shiftIn(outletId: string, openingCash: number, pin: string): Promise<CashierResult> {
  const g = await guard(outletId, "payments.take");
  if (!g) return { ok: false, error: "notAllowed" };
  if (!amountSchema.safeParse(openingCash).success) return { ok: false, error: "invalid" };
  if (!pinOk.safeParse(pin).success) return { ok: false, error: "pinWrong" };
  const { data, error } = await g.db.rpc("shift_in", { p_outlet: outletId, p_opening_cash: openingCash, p_pin: pin });
  if (error) return fail(error);
  if ((data as { error?: string } | null)?.error === "pinWrong") return { ok: false, error: "pinWrong" };
  return done(outletId);
}

/** Cash in / out: amount + remark + PIN. */
export async function cashMove(outletId: string, shiftId: string, kind: "in" | "out", amount: number, reason: string, pin: string): Promise<CashierResult> {
  const g = await guard(outletId, "payments.take");
  if (!g) return { ok: false, error: "notAllowed" };
  if (!uuid.safeParse(shiftId).success || (kind !== "in" && kind !== "out") || !amountSchema.min(1).safeParse(amount).success) return { ok: false, error: "invalid" };
  if (!z.string().trim().min(1).max(120).safeParse(reason).success) return { ok: false, error: "reason" };
  if (!pinOk.safeParse(pin).success) return { ok: false, error: "pinWrong" };
  const { data, error } = await g.db.rpc("cash_move", { p_shift: shiftId, p_kind: kind, p_amount: amount, p_reason: reason, p_pin: pin });
  if (error) return fail(error);
  return approved(data) ?? done(outletId);
}

/** Shift out: PIN + counted cash; returns the shift's figures for its report. */
export async function shiftOut(outletId: string, shiftId: string, counted: number, note: string, pin: string): Promise<CashierResult<ShiftSummary>> {
  const g = await guard(outletId, "payments.take");
  if (!g) return { ok: false, error: "notAllowed" };
  if (!uuid.safeParse(shiftId).success || !amountSchema.safeParse(counted).success) return { ok: false, error: "invalid" };
  if (!pinOk.safeParse(pin).success) return { ok: false, error: "pinWrong" };
  const { data, error } = await g.db.rpc("shift_out", { p_shift: shiftId, p_counted: counted, p_note: noteSchema.parse(note), p_pin: pin });
  if (error) return fail(error);
  if ((data as { error?: string } | null)?.error === "pinWrong") return { ok: false, error: "pinWrong" };
  return done(outletId, data as ShiftSummary);
}
