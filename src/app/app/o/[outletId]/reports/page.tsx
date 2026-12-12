import { getTranslations } from "next-intl/server";
import type { CSSProperties } from "react";
import { ScreenHead } from "@/components/HelpButton";
import { createClient } from "@/lib/supabase/server";
import type { PaymentMethod } from "@/modules/cashier/data";
import { startOfToday } from "@/modules/cashier/data";
import { chartColor } from "@/modules/reports/chart-color";
import { loadReportBills } from "@/modules/reports/data";
import { periodDays, PERIODS, summarize, type Period } from "@/modules/reports/reports";
import { getOutletContext } from "@/modules/tenancy/outlet";
import { can } from "@/modules/tenancy/roles";
import { ReportsView } from "./ReportsView";
import { ShiftList } from "./ShiftList";
import { DailyReportPicker } from "./DailyReportPicker";
import { FeedbackPanel } from "./FeedbackPanel";
import { loadFeedback } from "@/modules/feedback/data";

export default async function ReportsPage({ params, searchParams }: PageProps<"/app/o/[outletId]/reports">) {
  const { outletId } = await params;
  const sp = await searchParams;
  const period: Period = (PERIODS as readonly string[]).includes(String(sp.p)) ? (sp.p as Period) : "today";
  const ctx = await getOutletContext(outletId);
  if (!can(ctx.role, "reports.view")) {
    const tn = await getTranslations("reports");
    return <p className="card max-w-xl text-muted">{tn("noAccess")}</p>;
  }
  const days = periodDays(period, ctx.outlet.timezone);
  // Start of the first day: today's local midnight minus (days - 1) days.
  const since = new Date(Date.parse(startOfToday(ctx.outlet.timezone)) - (days.length - 1) * 24 * 3600 * 1000).toISOString();
  const db = (await createClient())!;
  const [{ bills, historyLimited }, { data: o }, { data: shifts }, feedback] = await Promise.all([
    loadReportBills(outletId, since),
    db.from("outlets").select("payment_methods, logo_path, tax_name").eq("id", outletId).single(),
    db
      .from("shifts")
      .select("id, opened_at, closed_at, expected_cash, counted_cash")
      .eq("outlet_id", outletId)
      .not("closed_at", "is", null)
      .gte("closed_at", since)
      .order("closed_at", { ascending: false })
      .limit(60),
    loadFeedback(db, outletId, since),
  ]);
  const summary = summarize(bills, ctx.outlet.timezone, days);
  // Today: bills still open at the tables (moved here from the cashier, where staff see the screen).
  let openNow: { count: number; total: number } | null = null;
  if (period === "today") {
    const { data: open } = await db
      .from("orders")
      .select("table_label, order_lines ( unit_price, qty, bill_id )")
      .eq("outlet_id", outletId)
      .is("cancelled_at", null)
      .gte("created_at", new Date(Date.parse(startOfToday(ctx.outlet.timezone)) - 2 * 24 * 3600 * 1000).toISOString());
    const labels = new Set<string>();
    let total = 0;
    for (const o of open ?? []) {
      const unpaid = (o.order_lines as { unit_price: number; qty: number; bill_id: string | null }[]).filter((l) => !l.bill_id);
      if (!unpaid.length) continue;
      labels.add(o.table_label);
      total += unpaid.reduce((sum, l) => sum + l.unit_price * l.qty, 0);
    }
    openNow = { count: labels.size, total };
  }
  const t = await getTranslations("reports");
  const tt = await getTranslations("tables");
  const tableName = (l: string) => (/^\d+$/.test(l) ? tt("tableN", { n: l }) : l);
  return (
    <div style={{ "--chart": chartColor(ctx.outlet.brandColor, ctx.outlet.theme) } as CSSProperties}>
      <ScreenHead title={t("title")} topic="reports" outlet={outletId} />
      <div className="mb-3.5">
        <DailyReportPicker
          outletId={outletId}
          days={periodDays("d30", ctx.outlet.timezone).reverse()}
          outletName={ctx.outlet.name}
          logoPath={(o as { logo_path?: string | null } | null)?.logo_path ?? null}
          currency={ctx.outlet.currency}
          methods={(o?.payment_methods as PaymentMethod[]) ?? []}
          taxName={(o as { tax_name?: string } | null)?.tax_name || "SST"}
        />
      </div>
      <ReportsView
        openNow={openNow}
        period={period}
        days={days}
        summary={summary}
        bills={bills.filter((b) => days.includes(new Intl.DateTimeFormat("en-CA", { timeZone: ctx.outlet.timezone }).format(new Date(b.paidAt))))}
        currency={ctx.outlet.currency}
        timezone={ctx.outlet.timezone}
        outletName={ctx.outlet.name}
        methods={(o?.payment_methods as PaymentMethod[]) ?? []}
        taxName={(o as { tax_name?: string } | null)?.tax_name || "SST"}
        historyLimited={historyLimited}
      />
      <div className="mt-3.5">
        <FeedbackPanel summary={feedback.summary} recent={feedback.recent} googleClicks={feedback.googleClicks} tableName={tableName} />
      </div>
      <div className="mt-3.5">
        <ShiftList
          outletId={outletId}
          currency={ctx.outlet.currency}
          outletName={ctx.outlet.name}
          methods={(o?.payment_methods as PaymentMethod[]) ?? []}
          rows={(shifts ?? []).map((x) => ({ id: x.id, openedAt: x.opened_at, closedAt: x.closed_at!, expected: x.expected_cash ?? 0, counted: x.counted_cash ?? 0 }))}
        />
      </div>
    </div>
  );
}
