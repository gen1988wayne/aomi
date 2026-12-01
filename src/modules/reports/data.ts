import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getPlans } from "@/modules/plans/server";
import type { ReportBill } from "./reports";

/**
 * Receipts paid since `sinceIso`. Free plan keeps FREE_PLAN.reportHistoryDays
 * of history; the Unlimited sales history add-on lifts that.
 */
export async function loadReportBills(outletId: string, sinceIso: string): Promise<{ bills: ReportBill[]; historyLimited: boolean }> {
  const db = (await createClient())!;
  const { data: unlimited } = await db.rpc("has_addon", { p_outlet: outletId, p_addon: "unlimited_history" });
  const { limits } = await getPlans();
  const floor = new Date(Date.now() - limits.freeHistoryDays * 24 * 3600 * 1000).toISOString();
  const since = unlimited ? sinceIso : sinceIso > floor ? sinceIso : floor;
  const { data, error } = await db
    .from("bills")
    .select("receipt_no, paid_at, table_label, split, method_id, method_name, subtotal, service_charge, sst, rounding, total, order_nos, items, voided_at, share_no, discount, voucher_name, discount_reason")
    .eq("outlet_id", outletId)
    .gte("paid_at", since)
    .order("paid_at")
    .limit(20000);
  if (error) throw error;
  return {
    historyLimited: !unlimited,
    bills: (data ?? []).map((b) => ({
      receiptNo: b.receipt_no,
      paidAt: b.paid_at,
      tableLabel: b.table_label,
      split: b.split,
      methodId: b.method_id,
      methodName: b.method_name,
      subtotal: b.subtotal,
      discount: b.discount ?? 0,
      voucherName: b.voucher_name,
      discountReason: b.discount_reason,
      serviceCharge: b.service_charge,
      sst: b.sst,
      rounding: b.rounding,
      total: b.total,
      orderNos: b.order_nos,
      // Equal-split shares all list the table's items; count them once (on share 1).
      items: ((b.share_no ?? 1) > 1 ? [] : (b.items as { name: string; qty: number; unitPrice: number }[])).map((i) => ({ name: i.name, qty: i.qty, unitPrice: i.unitPrice })),
      voided: !!b.voided_at,
    })),
  };
}
