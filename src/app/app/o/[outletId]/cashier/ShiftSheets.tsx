"use client";
import { useFormatter, useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { Sheet } from "@/components/Sheet";
import type { PaymentMethod } from "@/modules/cashier/data";
import { shiftReportLines, type ShiftLabels, type ShiftSummary } from "@/modules/cashier/shift";
import { countTotal, CURRENCIES, DENOMINATIONS, formatMoney, formatMoneyShort, toMinor, type CurrencyCode } from "@/modules/money";
import { usePrinter } from "@/modules/printing/usePrinter";
import { useCashierText } from "./Cashier";
import { Paper, printWithDialog } from "./Receipt";

export function useShiftLabels(methods: PaymentMethod[]): ShiftLabels {
  const t = useTranslations("shift.report");
  const text = useCashierText(methods);
  return {
    title: t("title"),
    opened: t("opened"),
    closed: t("closed"),
    openingCash: t("openingCash"),
    cashSales: t("cashSales"),
    cashIn: t("cashIn"),
    cashOut: t("cashOut"),
    expected: t("expected"),
    counted: t("counted"),
    over: t("over"),
    short: t("short"),
    exact: t("exact"),
    salesByMethod: t("salesByMethod"),
    receipts: t("receipts"),
    voids: t("voids"),
    note: t("note"),
    method: (id, name) => text.methodName(id, name),
  };
}

/** Count the drawer by notes and coins, or type the total. Reports the total in minor units (null if invalid). */
export function CashCounter({ currency, onChange }: { currency: CurrencyCode; onChange: (minor: number | null) => void }) {
  const t = useTranslations("shift");
  const [mode, setMode] = useState<"count" | "total">("count");
  const [counts, setCounts] = useState<Record<number, number>>({});
  const [total, setTotal] = useState("");
  const sym = CURRENCIES[currency].symbol;
  const label = (v: number) => (CURRENCIES[currency].minorDigits === 0 || v >= 100 ? formatMoneyShort(v, currency) : currency === "MYR" ? `${v} sen` : currency === "THB" ? `${v} สต.` : `${v}¢`);
  const counted = countTotal(counts, currency);

  function setCount(v: number, n: number) {
    const next = { ...counts, [v]: Math.max(0, Math.min(9999, Math.floor(n) || 0)) };
    setCounts(next);
    onChange(countTotal(next, currency));
  }

  return (
    <div className="flex flex-col gap-2.5">
      <div className="inline-flex self-start rounded-xl bg-soft p-1" role="tablist">
        {(["count", "total"] as const).map((m) => (
          <button
            key={m}
            role="tab"
            aria-selected={mode === m}
            onClick={() => {
              setMode(m);
              if (m === "count") onChange(counted);
              else {
                try {
                  onChange(total.trim() ? toMinor(total, currency) : null);
                } catch {
                  onChange(null);
                }
              }
            }}
            className={`min-h-9 rounded-[9px] px-3 py-1.5 text-sm font-bold ${mode === m ? "bg-card text-ink shadow" : "text-muted"}`}
          >
            {t(m === "count" ? "countByNotes" : "enterTotal")}
          </button>
        ))}
      </div>
      {mode === "count" ? (
        <>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
            {DENOMINATIONS[currency].map((v) => (
              <label key={v} className="flex items-center justify-between gap-2 text-sm">
                <span className="w-16 font-semibold">{label(v)}</span>
                <span className="text-muted">×</span>
                <input
                  className="inp w-20 min-h-10 px-2 py-1.5 text-center"
                  inputMode="numeric"
                  aria-label={t("piecesOf", { value: label(v) })}
                  value={counts[v] ? String(counts[v]) : ""}
                  placeholder="0"
                  onChange={(e) => setCount(v, Number(e.target.value.replace(/[^0-9]/g, "")))}
                />
              </label>
            ))}
          </div>
          <div className="flex justify-between text-lg">
            <b>{t("countedTotal")}</b>
            <b className="tabular-nums">{formatMoney(counted, currency)}</b>
          </div>
        </>
      ) : (
        <label className="field">
          {t("totalCash", { symbol: sym })}
          <input
            className="inp text-lg"
            inputMode="decimal"
            value={total}
            placeholder="0.00"
            onChange={(e) => {
              setTotal(e.target.value);
              try {
                onChange(e.target.value.trim() ? toMinor(e.target.value, currency) : null);
              } catch {
                onChange(null);
              }
            }}
          />
        </label>
      )}
    </div>
  );
}

/** Printable end-of-day report (USB printer when set up, otherwise the print dialog). */
export function ShiftReportSheet({
  shift,
  outletName,
  currency,
  methods,
  onClose,
}: {
  shift: ShiftSummary;
  outletName: string;
  currency: CurrencyCode;
  methods: PaymentMethod[];
  onClose: () => void;
}) {
  const t = useTranslations("shift");
  const tc = useTranslations("cashier");
  const f = useFormatter();
  const labels = useShiftLabels(methods);
  const printer = usePrinter();
  const [status, setStatus] = useState<string | null>(null);
  const lines = useMemo(
    () => shiftReportLines(shift, outletName, currency, labels, (iso) => f.dateTime(new Date(iso), { dateStyle: "medium", timeStyle: "short" })),
    [shift, outletName, currency, labels, f],
  );
  const diff = shift.difference;
  return (
    <Sheet
      title={t("reportTitle")}
      onClose={onClose}
      footer={
        <>
          <button
            className="btn btn-sec"
            onClick={async () => {
              const ok = await printer.printLines(lines);
              if (ok) setStatus(tc("printedUsb"));
              else printWithDialog();
            }}
          >
            {tc("print")}
          </button>
          <div className="grow" />
          <button className="btn" onClick={onClose}>
            {tc("done")}
          </button>
        </>
      }
    >
      {diff !== null ? (
        <p role="status" className={`m-0 rounded-xl p-3 text-center text-lg font-bold ${diff === 0 ? "bg-soft text-ok" : "bg-soft text-bad"}`}>
          {diff === 0 ? t("resultExact") : diff > 0 ? t("resultOver", { amount: formatMoney(diff, currency) }) : t("resultShort", { amount: formatMoney(-diff, currency) })}
        </p>
      ) : null}
      {status ? <p className="m-0 text-center text-sm">{status}</p> : null}
      <div className="bg-soft p-3">
        <Paper lines={lines} />
      </div>
      <p className="m-0 text-center text-[13px] text-muted">{t("reportNote")}</p>
    </Sheet>
  );
}
