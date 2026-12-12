"use client";
import { useFormatter, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Sheet } from "@/components/Sheet";
import type { PaymentMethod } from "@/modules/cashier/data";
import type { ShiftSummary } from "@/modules/cashier/shift";
import { cashDifference, formatMoney, type CurrencyCode } from "@/modules/money";
import { getDailyReport, type DailyReportData } from "../reports/actions";
import { DailyReportSheet } from "../reports/DailyReportSheet";
import { shiftOut } from "./actions";
import { PinBox } from "./CounterSheet";
import { CashCounter } from "./ShiftSheets";

/**
 * "Close counter" (end of day): warn about unpaid bills, count the cash
 * drawer if a shift is open, then show the daily report and ask whether to
 * print it (it can be printed again any time from Reports).
 */
export function CloseCounterSheet({
  outletId,
  currency,
  methods,
  shift,
  unpaid,
  outletName,
  logoPath,
  taxName,
  tableName,
  onClose,
  onFinished,
}: {
  outletId: string;
  currency: CurrencyCode;
  methods: PaymentMethod[];
  /** The open shift (when shifts are on): its cash is counted as part of closing. */
  shift: ShiftSummary | null;
  unpaid: { label: string; subtotal: number }[];
  outletName: string;
  logoPath: string | null;
  taxName?: string;
  tableName: (label: string) => string;
  onClose: () => void;
  onFinished: () => void;
}) {
  const t = useTranslations("daily");
  const tr = useTranslations("shift.report");
  const tc = useTranslations("cashier");
  const f = useFormatter();
  const [stage, setStage] = useState<"check" | "cash" | "report">("check");
  const [counted, setCounted] = useState<number | null>(0);
  const [note, setNote] = useState("");
  const [pin, setPin] = useState("");
  const tk = useTranslations("counter");
  const [data, setData] = useState<DailyReportData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const money = (n: number) => formatMoney(n, currency);
  const diff = shift && counted !== null ? cashDifference(counted, shift.expectedCash) : null;

  const loadReport = () =>
    start(async () => {
      const d = await getDailyReport(outletId);
      if (!d) return setErr(tc("errors.failed"));
      setData(d);
      setStage("report");
    });

  if (stage === "report" && data) {
    return (
      <DailyReportSheet
        data={data}
        outletName={outletName}
        logoPath={logoPath}
        currency={currency}
        methods={methods}
        taxName={taxName}
        asking
        onClose={() => {
          onFinished();
          onClose();
        }}
      />
    );
  }

  if (stage === "cash" && shift) {
    return (
      <Sheet
        title={t("countTitle")}
        onClose={() => setStage("check")}
        footer={
          <>
            <button className="btn btn-sec" onClick={() => setStage("check")}>
              {tc("back")}
            </button>
            <div className="grow" />
            <button
              className="btn min-h-14 text-lg"
              disabled={pending || counted === null || !/^[0-9]{4,6}$/.test(pin)}
              onClick={() =>
                start(async () => {
                  const r = await shiftOut(outletId, shift.id, counted ?? 0, note, pin);
                  if (!r.ok) {
                    setPin("");
                    return setErr(r.error === "pinWrong" ? tk("pinWrong") : r.error === "pinLocked" ? tk("pinLocked") : tc(`errors.${r.error}` as "errors.failed"));
                  }
                  const d = await getDailyReport(outletId);
                  if (!d) return setErr(tc("errors.failed"));
                  setData(d);
                  setStage("report");
                })
              }
              data-testid="close-counter-confirm"
            >
              🔒 {t("closeNow")}
            </button>
          </>
        }
      >
        <p className="m-0 text-sm text-muted">{t("countHint")}</p>
        <CashCounter currency={currency} onChange={setCounted} />
        <div className="rounded-xl bg-soft p-3 text-sm">
          <div className="flex justify-between py-0.5">
            <span>{tr("expected")}</span>
            <b className="tabular-nums">{money(shift.expectedCash)}</b>
          </div>
          <div className="flex justify-between py-0.5">
            <span>{tr("counted")}</span>
            <b className="tabular-nums">{counted === null ? "–" : money(counted)}</b>
          </div>
          {diff ? (
            <div className={`flex justify-between py-1 text-lg font-bold ${diff.kind === "exact" ? "text-ok" : "text-bad"}`}>
              <span>{tr(diff.kind)}</span>
              <span className="tabular-nums">{money(diff.amount)}</span>
            </div>
          ) : null}
        </div>
        <label className="field">
          {t("note")}
          <input className="inp" value={note} maxLength={300} placeholder={t("notePh")} onChange={(e) => setNote(e.target.value)} />
        </label>
        <PinBox value={pin} onChange={setPin} />
        {err ? <p role="alert" className="m-0 font-semibold text-bad">{err}</p> : null}
      </Sheet>
    );
  }

  // Check: unpaid bills, then continue.
  return (
    <Sheet
      title={`🔒 ${t("closeTitle")}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-sec" onClick={onClose}>
            {tc("back")}
          </button>
          <div className="grow" />
          <button className="btn min-h-14 text-lg" disabled={pending} onClick={() => (shift ? setStage("cash") : loadReport())} data-testid="close-counter-next">
            {shift ? t("nextCount") : unpaid.length ? t("closeAnyway") : t("closeNow")}
          </button>
        </>
      }
    >
      <p className="m-0">{t("closeLead", { date: f.dateTime(new Date(), { weekday: "long", day: "numeric", month: "long" }) })}</p>
      {unpaid.length ? (
        <div className="rounded-xl bg-[color-mix(in_srgb,var(--warn)_16%,transparent)] p-3" role="alert" data-testid="unpaid-warning">
          <b>⚠️ {t("unpaid", { count: unpaid.length })}</b>
          <ul className="m-0 mt-1 list-disc pl-5 text-sm">
            {unpaid.slice(0, 8).map((u) => (
              <li key={u.label}>
                {tableName(u.label)} · {money(u.subtotal)}
              </li>
            ))}
          </ul>
          <span className="mt-1 block text-xs">{t("unpaidHint")}</span>
        </div>
      ) : (
        <p className="m-0 rounded-xl bg-[color-mix(in_srgb,var(--ok)_12%,transparent)] p-3 text-sm font-semibold">✓ {t("allPaid")}</p>
      )}
      <ol className="m-0 flex list-decimal flex-col gap-1 pl-5 text-sm text-muted">
        {shift ? <li>{t("stepCount")}</li> : null}
        <li>{t("stepReport")}</li>
        <li>{t("stepPrint")}</li>
      </ol>
      {err ? <p role="alert" className="m-0 font-semibold text-bad">{err}</p> : null}
    </Sheet>
  );
}
