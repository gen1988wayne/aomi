"use client";
import { useFormatter, useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { Sheet } from "@/components/Sheet";
import type { PaymentMethod } from "@/modules/cashier/data";
import { mediaUrl } from "@/modules/media/media";
import { formatMoney, type CurrencyCode } from "@/modules/money";
import { usePrinter } from "@/modules/printing/usePrinter";
import { dailyReportLines, type DailyLabels } from "@/modules/reports/daily";
import { useCashierText } from "../cashier/Cashier";
import { Paper, printWithDialog } from "../cashier/Receipt";
import type { DailyReportData } from "./actions";

export function useDailyLabels(methods: PaymentMethod[], taxName = "SST"): DailyLabels {
  const t = useTranslations("daily");
  const text = useCashierText(methods);
  return useMemo(
    () => ({
      ...(Object.fromEntries(
        ["title", "date", "printedAt", "sales", "receipts", "orders", "average", "subtotal", "discount", "service", "sst", "rounding", "byMethod", "bestSellers", "voids", "receiptRange", "cash", "openingCash", "cashSales", "cashIn", "cashOut", "expected", "counted", "over", "short", "exact", "noSales", "shifts"].map((k) => [k, t(`p.${k}`, { tax: taxName })]),
      ) as Omit<DailyLabels, "method">),
      method: (id: string, name: string) => text.methodName(id, name),
    }),
    [t, text, taxName],
  );
}

/**
 * The daily report (Z report). After "Close counter" it asks "Print the daily
 * report?"; from Reports it just offers Print.
 */
export function DailyReportSheet({
  data,
  outletName,
  logoPath,
  currency,
  methods,
  taxName,
  asking,
  onClose,
}: {
  data: DailyReportData;
  outletName: string;
  logoPath: string | null;
  currency: CurrencyCode;
  methods: PaymentMethod[];
  /** SST, VAT, PB1… */
  taxName?: string;
  /** Just closed the counter: ask whether to print. */
  asking?: boolean;
  onClose: () => void;
}) {
  const t = useTranslations("daily");
  const f = useFormatter();
  const labels = useDailyLabels(methods, taxName);
  const printer = usePrinter();
  const [status, setStatus] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  const dateLabel = f.dateTime(new Date(`${data.day}T12:00:00Z`), { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  const [printedAt] = useState(() => new Date().toISOString());
  const lines = useMemo(
    () => dailyReportLines(data.report, outletName, currency, labels, dateLabel, f.dateTime(new Date(printedAt), { dateStyle: "medium", timeStyle: "short" }), data.cash, data.shifts),
    [data, outletName, currency, labels, dateLabel, f, printedAt],
  );
  const r = data.report;
  const diff = data.cash && data.cash.counted !== null ? data.cash.counted - data.cash.expected : null;

  async function print() {
    setPrinting(true);
    const ok = await printer.printLines(lines);
    setPrinting(false);
    if (ok) setStatus(t("printed"));
    else printWithDialog();
  }

  return (
    <Sheet
      title={t("title", { date: dateLabel })}
      onClose={onClose}
      footer={
        asking ? (
          <div className="flex w-full flex-col gap-2" data-testid="print-question">
            <b className="text-center text-lg">🖨 {t("askPrint")}</b>
            <div className="grid grid-cols-2 gap-2">
              <button className="btn btn-sec min-h-14 text-lg" onClick={onClose} data-testid="daily-no-print">
                {t("noPrint")}
              </button>
              <button
                className="btn min-h-14 text-lg"
                disabled={printing}
                onClick={async () => {
                  await print();
                }}
                data-testid="daily-print"
              >
                {t("print")}
              </button>
            </div>
            {status ? (
              <button className="text-sm font-bold text-brand" onClick={onClose}>
                {t("done")} →
              </button>
            ) : (
              <span className="text-center text-xs text-muted">{t("laterInReports")}</span>
            )}
          </div>
        ) : (
          <>
            <button className="btn btn-sec" disabled={printing} onClick={print} data-testid="daily-print">
              🖨 {t("print")}
            </button>
            <div className="grow" />
            <button className="btn" onClick={onClose}>
              {t("close")}
            </button>
          </>
        )
      }
    >
      {asking ? <p className="m-0 rounded-xl bg-[color-mix(in_srgb,var(--ok)_14%,transparent)] p-3 text-center font-bold">✅ {t("closed")}</p> : null}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="daily-tiles">
        {[
          [t("p.sales"), formatMoney(r.sales, currency)],
          [t("p.receipts"), String(r.receipts)],
          [t("p.average"), formatMoney(r.averageBill, currency)],
          [t("p.voids"), String(r.voids.count)],
        ].map(([k, v]) => (
          <div key={k} className="rounded-xl bg-soft p-2.5 text-center">
            <span className="block text-xs text-muted">{k}</span>
            <b className="text-lg tabular-nums">{v}</b>
          </div>
        ))}
      </div>
      {diff !== null ? (
        <p className={`m-0 rounded-xl bg-soft p-2.5 text-center font-bold ${diff === 0 ? "text-ok" : "text-bad"}`}>
          {diff === 0 ? t("cashExact") : diff > 0 ? t("cashOver", { amount: formatMoney(diff, currency) }) : t("cashShort", { amount: formatMoney(-diff, currency) })}
        </p>
      ) : null}
      {status ? <p className="m-0 text-center text-sm font-semibold">{status}</p> : null}
      <div className="bg-soft p-3">
        <Paper lines={lines} logoUrl={mediaUrl(logoPath)} />
      </div>
    </Sheet>
  );
}
