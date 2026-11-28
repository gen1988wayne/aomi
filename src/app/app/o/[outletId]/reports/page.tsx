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
  const [{ bills, historyLimited }, { data: o }] = await Promise.all([
    loadReportBills(outletId, since),
    (await createClient())!.from("outlets").select("payment_methods").eq("id", outletId).single(),
  ]);
  const summary = summarize(bills, ctx.outlet.timezone, days);
  const t = await getTranslations("reports");
  return (
    <div style={{ "--chart": chartColor(ctx.outlet.brandColor, ctx.outlet.theme) } as CSSProperties}>
      <ScreenHead title={t("title")} topic="reports" />
      <ReportsView
        period={period}
        days={days}
        summary={summary}
        bills={bills.filter((b) => days.includes(new Intl.DateTimeFormat("en-CA", { timeZone: ctx.outlet.timezone }).format(new Date(b.paidAt))))}
        currency={ctx.outlet.currency}
        timezone={ctx.outlet.timezone}
        outletName={ctx.outlet.name}
        methods={(o?.payment_methods as PaymentMethod[]) ?? []}
        historyLimited={historyLimited}
      />
    </div>
  );
}
