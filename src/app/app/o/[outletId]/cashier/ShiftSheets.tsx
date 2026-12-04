"use client";
import { useFormatter, useTranslations } from "next-intl";
import { useMemo, useState, useTransition } from "react";
import { Sheet } from "@/components/Sheet";
import type { PaymentMethod } from "@/modules/cashier/data";
import { shiftReportLines, type ShiftLabels, type ShiftSummary } from "@/modules/cashier/shift";
import { cashDifference, countTotal, CURRENCIES, DENOMINATIONS, formatMoney, toMinor, type CurrencyCode } from "@/modules/money";
import { usePrinter } from "@/modules/printing/usePrinter";
import { addCashMovement, closeShift, openShift } from "./actions";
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
  const label = (v: number) => (v >= 100 ? `${sym} ${v / 100}` : currency === "MYR" ? `${v} sen` : `${v}¢`);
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
                  onChange(total.trim() ? toMinor(total) : null);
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
                onChange(e.target.value.trim() ? toMinor(e.target.value) : null);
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

export function OpenShiftSheet({ outletId, currency, onClose, onDone }: { outletId: string; currency: CurrencyCode; onClose: () => void; onDone: () => void }) {
  const t = useTranslations("shift");
  const tc = useTranslations("cashier");
  const [amount, setAmount] = useState<number | null>(0);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <Sheet
      title={t("openTitle")}
      onClose={onClose}
      footer={
        <button
          className="btn min-h-14 w-full text-lg"
          disabled={pending || amount === null}
          onClick={() =>
            start(async () => {
              const r = await openShift(outletId, amount ?? 0);
              if (r.ok) onDone();
              else setError(tc(`errors.${r.error}` as "errors.failed"));
            })
          }
        >
          {t("openButton", { amount: formatMoney(amount ?? 0, currency) })}
        </button>
      }
    >
      <p className="m-0 text-sm text-muted">{t("openHint")}</p>
      <CashCounter currency={currency} onChange={setAmount} />
      {error ? <p role="alert" className="m-0 font-semibold text-bad">{error}</p> : null}
    </Sheet>
  );
}

function Row({ a, b, strong }: { a: string; b: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-2.5 py-1 ${strong ? "text-lg font-bold" : ""}`}>
      <span>{a}</span>
      <span className="tabular-nums">{b}</span>
    </div>
  );
}

export function ShiftSheet({
  outletId,
  shift,
  currency,
  methods,
  onClose,
  onClosed,
}: {
  outletId: string;
  shift: ShiftSummary;
  currency: CurrencyCode;
  methods: PaymentMethod[];
  onClose: () => void;
  onClosed: (s: ShiftSummary) => void;
}) {
  const t = useTranslations("shift");
  const tr = useTranslations("shift.report");
  const tc = useTranslations("cashier");
  const f = useFormatter();
  const [mode, setMode] = useState<"view" | "in" | "out" | "close">("view");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [counted, setCounted] = useState<number | null>(0);
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [pending, start] = useTransition();
  const money = (n: number) => formatMoney(n, currency);
  const diff = counted === null ? null : cashDifference(counted, shift.expectedCash);

  function saveMovement(kind: "in" | "out") {
    let minor: number;
    try {
      minor = toMinor(amount);
      if (minor < 1) throw new Error();
    } catch {
      return setMsg({ text: t("amountInvalid"), bad: true });
    }
    start(async () => {
      const r = await addCashMovement(outletId, shift.id, kind, minor, reason);
      if (r.ok) {
        setMsg({ text: t(kind === "in" ? "savedIn" : "savedOut", { amount: money(minor) }) });
        setAmount("");
        setReason("");
        setMode("view");
      } else setMsg({ text: tc(`errors.${r.error}` as "errors.failed"), bad: true });
    });
  }

  if (mode === "close") {
    return (
      <Sheet
        title={t("closeTitle")}
        onClose={() => setMode("view")}
        footer={
          <>
            <button className="btn btn-sec" onClick={() => setMode("view")}>
              {tc("back")}
            </button>
            <div className="grow" />
            <button
              className="btn min-h-14 text-lg"
              disabled={pending || counted === null}
              onClick={() =>
                start(async () => {
                  const r = await closeShift(outletId, shift.id, counted ?? 0, note);
                  if (r.ok) onClosed(r.data!);
                  else setMsg({ text: tc(`errors.${r.error}` as "errors.failed"), bad: true });
                })
              }
            >
              {t("closeButton")}
            </button>
          </>
        }
      >
        <p className="m-0 text-sm text-muted">{t("closeHint")}</p>
        <CashCounter currency={currency} onChange={setCounted} />
        <div className="rounded-xl bg-soft p-3">
          <Row a={tr("expected")} b={money(shift.expectedCash)} />
          <Row a={tr("counted")} b={counted === null ? "–" : money(counted)} />
          {diff ? (
            <div className={`flex justify-between py-1 text-lg font-bold ${diff.kind === "exact" ? "text-ok" : "text-bad"}`}>
              <span>{tr(diff.kind)}</span>
              <span className="tabular-nums">{money(diff.amount)}</span>
            </div>
          ) : null}
        </div>
        <label className="field">
          {t("closeNote")}
          <input className="inp" value={note} maxLength={300} placeholder={t("closeNotePh")} onChange={(e) => setNote(e.target.value)} />
        </label>
        {msg?.bad ? <p role="alert" className="m-0 font-semibold text-bad">{msg.text}</p> : null}
      </Sheet>
    );
  }

  return (
    <Sheet title={t("title")} onClose={onClose}>
      <p className="m-0 text-sm text-muted">{t("since", { time: f.dateTime(new Date(shift.openedAt), { dateStyle: "medium", timeStyle: "short" }) })}</p>
      <div className="rounded-xl bg-soft p-3">
        <Row a={tr("openingCash")} b={money(shift.openingCash)} />
        <Row a={`+ ${tr("cashSales")}`} b={money(shift.cashSales)} />
        <Row a={`+ ${tr("cashIn")}`} b={money(shift.cashIn)} />
        <Row a={`− ${tr("cashOut")}`} b={money(shift.cashOut)} />
        <Row a={t("shouldBeInDrawer")} b={money(shift.expectedCash)} strong />
      </div>
      {shift.methods.length ? (
        <div className="text-sm">
          <b>{tr("salesByMethod")}</b>
          {shift.methods.map((m) => (
            <MethodRow key={m.methodId} methods={methods} m={m} money={money} />
          ))}
        </div>
      ) : null}
      {msg ? (
        <p role={msg.bad ? "alert" : "status"} className={`m-0 rounded-xl bg-soft p-3 text-sm font-semibold ${msg.bad ? "text-bad" : ""}`}>
          {msg.text}
        </p>
      ) : null}
      {mode === "in" || mode === "out" ? (
        <div className="flex flex-col gap-2.5 rounded-xl border border-line p-3">
          <b>{t(mode === "in" ? "cashInTitle" : "cashOutTitle")}</b>
          <label className="field">
            {t("amount", { symbol: CURRENCIES[currency].symbol })}
            <input className="inp" inputMode="decimal" value={amount} autoFocus placeholder="0.00" onChange={(e) => setAmount(e.target.value)} />
          </label>
          <label className="field">
            {t("reason")}
            <input className="inp" value={reason} maxLength={120} placeholder={t(mode === "in" ? "reasonInPh" : "reasonOutPh")} onChange={(e) => setReason(e.target.value)} />
          </label>
          <div className="flex gap-2.5">
            <button className="btn btn-sec" onClick={() => setMode("view")}>
              {tc("back")}
            </button>
            <button className="btn grow" disabled={pending || !amount.trim() || !reason.trim()} onClick={() => saveMovement(mode)}>
              {t("save")}
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2.5">
          <button className="btn btn-sec" onClick={() => setMode("in")}>
            + {t("cashIn")}
          </button>
          <button className="btn btn-sec" onClick={() => setMode("out")}>
            − {t("cashOut")}
          </button>
          <button className="btn col-span-2 min-h-14 text-lg" onClick={() => setMode("close")}>
            {t("close")}
          </button>
        </div>
      )}
    </Sheet>
  );
}

function MethodRow({ methods, m, money }: { methods: PaymentMethod[]; m: ShiftSummary["methods"][number]; money: (n: number) => string }) {
  const text = useCashierText(methods);
  return (
    <div className="flex justify-between py-0.5">
      <span>
        {text.methodName(m.methodId, m.methodName)} ({m.count})
      </span>
      <span className="tabular-nums">{money(m.total)}</span>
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
