"use client";
import { useFormatter, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import type { PaymentMethod } from "@/modules/cashier/data";
import type { ShiftSummary } from "@/modules/cashier/shift";
import { formatMoney, type CurrencyCode } from "@/modules/money";
import { ShiftReportSheet } from "../cashier/ShiftSheets";
import { getShiftSummary } from "./actions";

export type ShiftRow = { id: string; openedAt: string; closedAt: string; expected: number; counted: number };

export function ShiftList({ outletId, rows, currency, outletName, methods }: { outletId: string; rows: ShiftRow[]; currency: CurrencyCode; outletName: string; methods: PaymentMethod[] }) {
  const t = useTranslations("shift");
  const f = useFormatter();
  const [open, setOpen] = useState<ShiftSummary | null>(null);
  const [pending, start] = useTransition();
  const when = (iso: string) => f.dateTime(new Date(iso), { dateStyle: "medium", timeStyle: "short" });
  return (
    <section className="card break-inside-avoid print:hidden">
      <h2 className="mb-2 text-[17px] font-bold">{t("pastShifts")}</h2>
      {rows.length === 0 ? (
        <p className="m-0 text-sm text-muted">{t("noPastShifts")}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="text-left text-[13px] text-muted">
                <th className="border-b border-line px-2.5 py-2">{t("col.closed")}</th>
                <th className="border-b border-line px-2.5 py-2 text-right">{t("col.expected")}</th>
                <th className="border-b border-line px-2.5 py-2 text-right">{t("col.counted")}</th>
                <th className="border-b border-line px-2.5 py-2 text-right">{t("col.difference")}</th>
                <th className="border-b border-line px-2.5 py-2" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const d = r.counted - r.expected;
                return (
                  <tr key={r.id}>
                    <td className="border-b border-line px-2.5 py-2">{when(r.closedAt)}</td>
                    <td className="border-b border-line px-2.5 py-2 text-right tabular-nums">{formatMoney(r.expected, currency)}</td>
                    <td className="border-b border-line px-2.5 py-2 text-right tabular-nums">{formatMoney(r.counted, currency)}</td>
                    <td className={`border-b border-line px-2.5 py-2 text-right font-bold tabular-nums ${d === 0 ? "text-ok" : "text-bad"}`}>
                      {d === 0 ? t("report.exact") : `${d > 0 ? t("report.over") : t("report.short")} ${formatMoney(Math.abs(d), currency)}`}
                    </td>
                    <td className="border-b border-line px-2.5 py-2 text-right">
                      <button
                        className="btn btn-sec min-h-8 px-2.5 py-1 text-[13px]"
                        disabled={pending}
                        onClick={() => start(async () => setOpen(await getShiftSummary(outletId, r.id)))}
                      >
                        {t("viewReport")}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {open ? <ShiftReportSheet shift={open} outletName={outletName} currency={currency} methods={methods} onClose={() => setOpen(null)} /> : null}
    </section>
  );
}
