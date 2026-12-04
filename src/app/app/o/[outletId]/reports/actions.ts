"use server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import type { ShiftSummary } from "@/modules/cashier/shift";
import { combineCash, dailyReport, type DailyCash, type DailyReport, type DailyShift } from "@/modules/reports/daily";
import { loadReportBills } from "@/modules/reports/data";
import { loadStaffNames } from "@/modules/cashier/staff-names";
import { localDay, localTime } from "@/modules/reports/reports";
import { getOutletContext } from "@/modules/tenancy/outlet";
import { can } from "@/modules/tenancy/roles";

/** Full figures of one shift (for viewing or reprinting its report). */
export async function getShiftSummary(outletId: string, shiftId: string): Promise<ShiftSummary | null> {
  const ctx = await getOutletContext(outletId);
  if (!can(ctx.role, "reports.view") || !z.uuid().safeParse(shiftId).success) return null;
  const { data } = await (await createClient())!.rpc("shift_summary", { p_shift: shiftId });
  return (data as ShiftSummary | null) ?? null;
}

export type DailyReportData = { report: DailyReport; cash: DailyCash | null; shifts: DailyShift[]; day: string };

/**
 * One business day's report (default: today, the outlet's local date): sales
 * from the receipts, plus the cash drawer of the shifts closed that day.
 * For "Close counter" on the cashier and for reprinting from Reports.
 */
export async function getDailyReport(outletId: string, day?: string): Promise<DailyReportData | null> {
  const ctx = await getOutletContext(outletId);
  if (!can(ctx.role, "reports.view") && !can(ctx.role, "payments.take")) return null;
  const tz = ctx.outlet.timezone;
  const d = day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : localDay(new Date().toISOString(), tz);
  // A little wider than the day in UTC; the report keeps only the local day.
  const from = new Date(Date.parse(`${d}T00:00:00Z`) - 36 * 3600_000).toISOString();
  const to = new Date(Date.parse(`${d}T00:00:00Z`) + 60 * 3600_000).toISOString();
  const { bills } = await loadReportBills(outletId, from);
  const db = (await createClient())!;
  const { data: shifts } = await db
    .from("shifts")
    .select("opening_cash, cash_sales, cash_in, cash_out, expected_cash, counted_cash, opened_at, closed_at, staff_id, closed_staff_id")
    .eq("outlet_id", outletId)
    .not("closed_at", "is", null)
    .gte("closed_at", from)
    .lte("closed_at", to);
  const today = (shifts ?? []).filter((s) => localDay(s.closed_at as string, tz) === d).sort((a, b) => (a.opened_at < b.opened_at ? -1 : 1));
  const nameOf = await loadStaffNames(db, today.flatMap((s) => [s.staff_id, s.closed_staff_id]));
  const cash = combineCash(
    today.map((s) => ({ openingCash: s.opening_cash, cashSales: s.cash_sales ?? 0, cashIn: s.cash_in ?? 0, cashOut: s.cash_out ?? 0, expected: s.expected_cash ?? 0, counted: s.counted_cash })),
  );
  const staffShifts: DailyShift[] = today.map((s) => ({
    staff: nameOf(s.staff_id ?? s.closed_staff_id) ?? "—",
    from: localTime(s.opened_at as string, tz),
    to: localTime(s.closed_at as string, tz),
    expected: s.expected_cash ?? 0,
    counted: s.counted_cash,
  }));
  return { report: dailyReport(bills.filter((b) => b.paidAt <= to), tz, d), cash, shifts: staffShifts, day: d };
}
