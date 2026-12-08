import "server-only";
import { createClient } from "@/lib/supabase/server";
import { isCurrencyCode, type CurrencyCode } from "@/modules/money";
import { loadReportBills } from "@/modules/reports/data";
import { listMyBusinesses } from "@/modules/tenancy/data";
import { can } from "@/modules/tenancy/roles";
import { daysBefore, openBills, outletToday, type OutletToday } from "./today";

export type TodayOutlet = OutletToday & { id: string; name: string; currency: CurrencyCode; open: { tables: number; amount: number } };
export type TodayBusiness = { id: string; name: string; outlets: TodayOutlet[] };

/** Live figures for every outlet the user may see reports for (owners and managers). */
export async function loadToday(userId: string): Promise<TodayBusiness[]> {
  const db = (await createClient())!;
  const businesses = (await listMyBusinesses(userId)).filter((b) => can(b.role, "reports.view"));
  const outletIds = businesses.flatMap((b) => b.outlets.map((o) => o.id));
  if (!outletIds.length) return [];
  const { data: tzRows } = await db.from("outlets").select("id, timezone").in("id", outletIds);
  const tz = new Map((tzRows ?? []).map((r) => [r.id, r.timezone as string]));
  const now = new Date();
  return Promise.all(
    businesses.map(async (b) => ({
      id: b.id,
      name: b.name,
      outlets: await Promise.all(
        b.outlets.map(async (o): Promise<TodayOutlet> => {
          const zone = tz.get(o.id) ?? "Asia/Kuala_Lumpur";
          // From the start of the same weekday last week (local time), to compare.
          const today = new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(now);
          // One extra day back covers any time zone; the summary filters by local day.
          const since = new Date(`${daysBefore(today, 8)}T00:00:00Z`).toISOString();
          const [{ bills }, lines] = await Promise.all([
            loadReportBills(o.id, since),
            db
              .from("order_lines")
              .select("unit_price, qty, orders!inner ( table_label, cancelled_at, created_at )")
              .eq("outlet_id", o.id)
              .is("bill_id", null)
              .is("orders.cancelled_at", null)
              .gte("orders.created_at", new Date(now.getTime() - 3 * 86400_000).toISOString()),
          ]);
          type L = { unit_price: number; qty: number; orders: { table_label: string } };
          return {
            id: o.id,
            name: o.name,
            currency: isCurrencyCode(o.currency) ? o.currency : "MYR",
            ...outletToday(bills, zone, now),
            open: openBills(((lines.data ?? []) as unknown as L[]).map((l) => ({ tableLabel: l.orders.table_label, unitPrice: l.unit_price, qty: l.qty }))),
          };
        }),
      ),
    })),
  );
}
