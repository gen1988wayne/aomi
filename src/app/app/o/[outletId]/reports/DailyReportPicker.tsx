"use client";
import { useFormatter, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import type { PaymentMethod } from "@/modules/cashier/data";
import type { CurrencyCode } from "@/modules/money";
import { getDailyReport, type DailyReportData } from "./actions";
import { DailyReportSheet } from "./DailyReportSheet";

/** Reports → Daily report: pick a day, view it and print it (any time, also after closing without printing). */
export function DailyReportPicker({ outletId, days, outletName, logoPath, currency, methods, taxName }: { outletId: string; days: string[]; outletName: string; logoPath: string | null; currency: CurrencyCode; methods: PaymentMethod[]; taxName?: string }) {
  const t = useTranslations("daily");
  const f = useFormatter();
  const [day, setDay] = useState(days[0]);
  const [data, setData] = useState<DailyReportData | null>(null);
  const [pending, start] = useTransition();
  const label = (d: string) => f.dateTime(new Date(`${d}T12:00:00Z`), { weekday: "short", day: "numeric", month: "short" });
  return (
    <section className="card flex flex-wrap items-center gap-3 print:hidden" data-testid="daily-picker">
      <div className="min-w-0 grow basis-60">
        <h2 className="text-[17px] font-bold">🧾 {t("reportsTitle")}</h2>
        <p className="m-0 text-sm text-muted">{t("reportsHint")}</p>
      </div>
      <select className="inp w-auto" value={day} onChange={(e) => setDay(e.target.value)} aria-label={t("pickDay")} data-testid="daily-day">
        {days.map((d, i) => (
          <option key={d} value={d}>
            {i === 0 ? `${t("today")} · ${label(d)}` : label(d)}
          </option>
        ))}
      </select>
      <button className="btn" disabled={pending} onClick={() => start(async () => setData(await getDailyReport(outletId, day)))} data-testid="daily-view">
        {t("viewPrint")}
      </button>
      {data ? <DailyReportSheet data={data} outletName={outletName} logoPath={logoPath} currency={currency} methods={methods} taxName={taxName} onClose={() => setData(null)} /> : null}
    </section>
  );
}
