"use client";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { BarList, Columns, TableView } from "@/components/charts/Charts";
import type { PaymentMethod } from "@/modules/cashier/data";
import { formatMoney, type CurrencyCode } from "@/modules/money";
import { bukkuRows, PERIODS, salesRows, sqlAccountingRows, toCsv, type Period, type ReportBill, type Summary } from "@/modules/reports/reports";
import { useCashierText } from "../cashier/Cashier";

function download(name: string, csv: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function ReportsView({
  period,
  days,
  summary: s,
  bills,
  currency,
  timezone,
  outletName,
  methods,
  historyLimited,
  taxName = "SST",
  openNow = null,
}: {
  period: Period;
  days: string[];
  summary: Summary;
  bills: ReportBill[];
  currency: CurrencyCode;
  timezone: string;
  outletName: string;
  methods: PaymentMethod[];
  historyLimited: boolean;
  taxName?: string;
  /** Today only: unpaid bills at the tables right now. */
  openNow?: { count: number; total: number } | null;
}) {
  const t = useTranslations("reports");
  const f = useFormatter();
  const text = useCashierText(methods);
  const money = (n: number) => formatMoney(n, currency);
  const dayLabel = (d: string) => f.dateTime(new Date(`${d}T12:00:00Z`), { day: "numeric", month: "short", timeZone: "UTC" });
  const hourLabel = (h: number) => f.dateTime(new Date(Date.UTC(2026, 0, 1, h)), { hour: "numeric", timeZone: "UTC" });
  const fileBase = `aomi-${outletName.replace(/[^\p{L}\p{N}]+/gu, "-").toLowerCase()}-${days[0]}_${days[days.length - 1]}`;

  const exportSales = () => {
    const h = Object.fromEntries(
      ["date", "time", "receipt", "table", "orders", "items", "subtotal", "discount", "service", "sst", "rounding", "total", "method", "status", "voided", "split"].map((k) => [k, t(`csv.${k}` as "csv.date", { tax: taxName })]),
    ) as Parameters<typeof salesRows>[2];
    const named = bills.map((b) => ({ ...b, methodName: text.methodName(b.methodId, b.methodName) }));
    download(`${fileBase}-sales.csv`, toCsv(salesRows(named, timezone, h, text.tableName, currency)));
  };
  const exportAccounting = (kind: "sql" | "bukku") => {
    const named = bills.map((b) => ({ ...b, methodName: text.methodName(b.methodId, b.methodName) }));
    download(`${fileBase}-${kind === "sql" ? "sql-accounting" : "bukku"}-DRAFT.csv`, toCsv(kind === "sql" ? sqlAccountingRows(named, timezone, currency) : bukkuRows(named, timezone, currency)));
  };

  const kpis: [string, string][] = [
    [t("kpi.sales"), money(s.sales)],
    [t("kpi.receipts"), f.number(s.receipts)],
    [t("kpi.orders"), f.number(s.orders)],
    [t("kpi.average"), money(s.averageBill)],
    ...(openNow ? ([[t("kpi.openNow", { count: openNow.count }), money(openNow.total)]] as [string, string][]) : []),
  ];

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2.5 print:hidden">
        <nav aria-label={t("period")} className="inline-flex rounded-xl bg-soft p-1">
          {PERIODS.map((p) => (
            <Link
              key={p}
              href={`?p=${p}`}
              aria-current={p === period ? "page" : undefined}
              className={`min-h-[38px] rounded-[9px] px-3.5 py-2 font-bold ${p === period ? "bg-card text-ink shadow" : "text-muted"}`}
            >
              {t(`periods.${p}`)}
            </Link>
          ))}
        </nav>
        {historyLimited ? <span className="text-[13px] text-muted">{t("historyNote")}</span> : null}
      </div>
      <p className="m-0 hidden text-sm print:block">
        {outletName} · {dayLabel(days[0])} – {dayLabel(days[days.length - 1])}
      </p>

      <div className="grid gap-3.5 [grid-template-columns:repeat(auto-fit,minmax(min(100%,170px),1fr))]">
        {kpis.map(([label, value]) => (
          <div key={label} className="card">
            <span className="text-sm text-muted">{label}</span>
            <b className="mt-1 block text-[clamp(24px,3vw,32px)] leading-tight font-extrabold">{value}</b>
          </div>
        ))}
      </div>

      <div className="grid gap-3.5 [grid-template-columns:repeat(auto-fit,minmax(min(100%,360px),1fr))]">
        <section className="card break-inside-avoid">
          <h2 className="mb-2 text-[17px] font-bold">{t("bestSellers")}</h2>
          <BarList empty={t("empty")} data={s.bestSellers.map((b) => ({ label: b.name, value: b.qty, display: `${b.qty}×` }))} />
          {s.bestSellers.length ? (
            <TableView summary={t("showTable")} head={[t("item"), t("qtyAmount")]} rows={s.bestSellers.map((b) => [b.name, `${b.qty}× · ${money(b.amount)}`])} />
          ) : null}
        </section>
        <section className="card break-inside-avoid">
          <h2 className="mb-2 text-[17px] font-bold">{t("methods")}</h2>
          <BarList
            empty={t("empty")}
            data={s.methods.map((m) => ({ label: text.methodName(m.id, m.name), value: m.amount, display: money(m.amount) }))}
          />
          {s.methods.length ? (
            <TableView
              summary={t("showTable")}
              head={[t("method"), t("amountCount")]}
              rows={s.methods.map((m) => [text.methodName(m.id, m.name), `${money(m.amount)} · ${t("receiptsN", { count: m.count })}`])}
            />
          ) : null}
        </section>
        <section className="card break-inside-avoid">
          <h2 className="text-[17px] font-bold">{t("busyHours")}</h2>
          <p className="mt-0.5 mb-3 text-[13px] text-muted">{t("busyHoursSub")}</p>
          <Columns
            ariaLabel={t("busyHours")}
            tickEvery={6}
            data={s.hours.map((h) => ({ label: `${hourLabel(h.hour)} · ${t("receiptsN", { count: h.receipts })}`, tick: hourLabel(h.hour), value: h.sales, display: money(h.sales) }))}
          />
          <TableView
            summary={t("showTable")}
            head={[t("hour"), t("sales")]}
            rows={s.hours.filter((h) => h.receipts).map((h) => [hourLabel(h.hour), `${money(h.sales)} · ${t("receiptsN", { count: h.receipts })}`])}
          />
        </section>
        {days.length > 1 ? (
          <section className="card break-inside-avoid">
            <h2 className="text-[17px] font-bold">{t("daily")}</h2>
            <p className="mt-0.5 mb-3 text-[13px] text-muted">{t("dailySub")}</p>
            <Columns
              ariaLabel={t("daily")}
              tickEvery={days.length > 7 ? 7 : 1}
              data={s.daily.map((d) => ({ label: `${dayLabel(d.day)} · ${t("receiptsN", { count: d.receipts })}`, tick: dayLabel(d.day), value: d.sales, display: money(d.sales) }))}
            />
            <TableView summary={t("showTable")} head={[t("day"), t("sales")]} rows={s.daily.map((d) => [dayLabel(d.day), money(d.sales)])} />
          </section>
        ) : null}
      </div>

      <section className="card flex flex-col gap-2.5 print:hidden">
        <h2 className="text-[17px] font-bold">{t("export")}</h2>
        <p className="m-0 text-sm text-muted">{t("exportHint", { count: bills.length })}</p>
        <div className="flex flex-wrap gap-2.5">
          <button className="btn btn-sec" disabled={!bills.length} onClick={exportSales}>
            {t("exportExcel")}
          </button>
          <button className="btn btn-sec" onClick={() => window.print()}>
            {t("exportPdf")}
          </button>
          <button className="btn btn-sec" disabled={!bills.length} onClick={() => exportAccounting("sql")}>
            {t("exportSql")}
          </button>
          <button className="btn btn-sec" disabled={!bills.length} onClick={() => exportAccounting("bukku")}>
            {t("exportBukku")}
          </button>
        </div>
        <p className="m-0 text-[13px] text-muted">{t("draftNote")}</p>
      </section>
    </div>
  );
}
