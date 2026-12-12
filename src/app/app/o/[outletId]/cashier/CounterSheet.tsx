"use client";
import { useFormatter, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Sheet } from "@/components/Sheet";
import type { PaymentMethod } from "@/modules/cashier/data";
import type { ShiftSummary } from "@/modules/cashier/shift";
import { cashDifference, CURRENCIES, formatMoney, toMinor, type CurrencyCode } from "@/modules/money";
import { cashMove, shiftIn, shiftOut } from "./actions";
import { CashCounter } from "./ShiftSheets";

export type CounterAction = "menu" | "in" | "out" | "shiftIn" | "shiftOut";

const QUICK_REASONS = { in: ["float", "change", "topUp"], out: ["supplier", "bank", "petty", "refund"] } as const;

/** 4–6 digit PIN box (the staff member's own PIN says who did it). */
export function PinBox({ value, onChange, autoFocus = false }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  const t = useTranslations("counter");
  return (
    <label className="field">
      {t("pin")}
      <input
        className="inp max-w-[220px] text-center text-2xl tracking-[0.4em]"
        type="password"
        inputMode="numeric"
        autoComplete="off"
        maxLength={6}
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))}
        data-testid="counter-pin"
      />
      <span className="text-xs font-normal">{t("pinHint")}</span>
    </label>
  );
}

/**
 * The cashier's Counter: Cash in, Cash out, Shift out (someone is on shift)
 * or Shift in (no one yet), and Close counter. Every action asks the PIN of
 * the person doing it; cash in/out also need a remark.
 */
export function CounterSheet({
  outletId,
  currency,
  shift,
  shiftStaff,
  lastShift,
  start: startAt = "menu",
  onClose,
  onDone,
  onShiftReport,
  onCloseCounter,
}: {
  outletId: string;
  currency: CurrencyCode;
  methods: PaymentMethod[];
  shift: ShiftSummary | null;
  shiftStaff: string | null;
  lastShift: { closedAt: string; counted: number | null; staff: string | null } | null;
  start?: CounterAction;
  onClose: () => void;
  onDone: (message: string) => void;
  onShiftReport: (s: ShiftSummary) => void;
  onCloseCounter: () => void;
}) {
  const t = useTranslations("counter");
  const tr = useTranslations("shift.report");
  const tc = useTranslations("cashier");
  const f = useFormatter();
  const [action, setAction] = useState<CounterAction>(startAt);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [pin, setPin] = useState("");
  const [counted, setCounted] = useState<number | null>(0);
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const money = (n: number) => formatMoney(n, currency);
  const sym = CURRENCIES[currency].symbol;
  const time = (iso: string) => f.dateTime(new Date(iso), { timeStyle: "short" });
  const errorText = (e: string) => (e === "pinWrong" ? t("pinWrong") : e === "pinLocked" ? t("pinLocked") : e === "reason" ? t("remarkNeeded") : tc(`errors.${e}` as "errors.failed"));
  const go = (a: CounterAction) => {
    setErr(null);
    setPin("");
    setAmount("");
    setReason("");
    setNote("");
    setCounted(0);
    setAction(a);
  };
  const back = startAt === "menu" ? () => go("menu") : onClose;
  const pinReady = /^[0-9]{4,6}$/.test(pin);

  if (action === "in" || action === "out") {
    let minor: number | null = null;
    try {
      minor = toMinor(amount, currency);
      if (minor < 1) minor = null;
    } catch {
      minor = null;
    }
    return (
      <Sheet
        title={action === "in" ? `💵 ${t("cashIn")}` : `💸 ${t("cashOut")}`}
        onClose={onClose}
        footer={
          <>
            <button className="btn btn-sec" onClick={back}>
              {tc("back")}
            </button>
            <div className="grow" />
            <button
              className="btn min-h-14 text-lg"
              disabled={pending || minor === null || !reason.trim() || !pinReady || !shift}
              onClick={() =>
                start(async () => {
                  const r = await cashMove(outletId, shift!.id, action, minor!, reason, pin);
                  if (r.ok) onDone(t(action === "in" ? "savedIn" : "savedOut", { amount: money(minor!) }));
                  else {
                    setPin("");
                    setErr(errorText(r.error));
                  }
                })
              }
              data-testid="counter-save"
            >
              {t("save")}
            </button>
          </>
        }
      >
        <label className="field">
          {t("amount", { symbol: sym })}
          <input className="inp text-2xl" inputMode="decimal" placeholder="0.00" autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="counter-amount" />
        </label>
        <label className="field">
          {t("remark")}
          <input className="inp" value={reason} maxLength={120} placeholder={t(action === "in" ? "remarkInPh" : "remarkOutPh")} onChange={(e) => setReason(e.target.value)} data-testid="counter-remark" />
        </label>
        <div className="flex flex-wrap gap-1.5">
          {QUICK_REASONS[action].map((q) => (
            <button key={q} type="button" className="rounded-full border border-line px-3 py-1 text-sm" onClick={() => setReason(t(`quick.${q}`))}>
              {t(`quick.${q}`)}
            </button>
          ))}
        </div>
        <PinBox value={pin} onChange={setPin} />
        {err ? (
          <p role="alert" className="m-0 font-semibold text-bad">
            {err}
          </p>
        ) : null}
      </Sheet>
    );
  }

  if (action === "shiftIn" || action === "shiftOut") {
    const diff = action === "shiftOut" && shift && counted !== null ? cashDifference(counted, shift.expectedCash) : null;
    const handover = action === "shiftIn" && lastShift?.counted != null && counted !== null ? counted - lastShift.counted : null;
    return (
      <Sheet
        title={action === "shiftIn" ? `👋 ${t("shiftIn")}` : `🔄 ${t("shiftOut")}`}
        onClose={onClose}
        footer={
          <>
            {startAt === "menu" ? (
              <button className="btn btn-sec" onClick={back}>
                {tc("back")}
              </button>
            ) : null}
            <div className="grow" />
            <button
              className="btn min-h-14 text-lg"
              disabled={pending || counted === null || !pinReady}
              onClick={() =>
                start(async () => {
                  if (action === "shiftIn") {
                    const r = await shiftIn(outletId, counted ?? 0, pin);
                    if (r.ok) onDone(t("shiftedIn"));
                    else {
                      setPin("");
                      setErr(errorText(r.error));
                    }
                  } else {
                    const r = await shiftOut(outletId, shift!.id, counted ?? 0, note, pin);
                    if (r.ok) onShiftReport(r.data!);
                    else {
                      setPin("");
                      setErr(errorText(r.error));
                    }
                  }
                })
              }
              data-testid="counter-save"
            >
              {action === "shiftIn" ? t("startShift") : t("endShift")}
            </button>
          </>
        }
      >
        <p className="m-0 text-sm text-muted">{t(action === "shiftIn" ? "shiftInHint" : "shiftOutHint")}</p>
        {action === "shiftIn" && lastShift ? (
          <p className="m-0 rounded-xl bg-soft p-3 text-sm" data-testid="handover">
            🔁 {lastShift.counted != null ? t("handover", { name: lastShift.staff ?? "—", amount: money(lastShift.counted), time: time(lastShift.closedAt) }) : t("handoverNoCount", { time: time(lastShift.closedAt) })}
          </p>
        ) : null}
        <CashCounter currency={currency} onChange={setCounted} />
        {action === "shiftOut" && shift ? (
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
        ) : null}
        {handover !== null && handover !== 0 ? (
          <p role="alert" className="m-0 rounded-xl bg-[color-mix(in_srgb,var(--warn)_16%,transparent)] p-3 text-sm font-semibold">
            ⚠️ {t(handover > 0 ? "handoverOver" : "handoverShort", { amount: money(Math.abs(handover)) })}
          </p>
        ) : null}
        {action === "shiftOut" ? (
          <label className="field">
            {t("note")}
            <input className="inp" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
          </label>
        ) : null}
        <PinBox value={pin} onChange={setPin} />
        {err ? (
          <p role="alert" className="m-0 font-semibold text-bad">
            {err}
          </p>
        ) : null}
      </Sheet>
    );
  }

  // Menu
  const items: { a: CounterAction | "close"; icon: string; show: boolean }[] = [
    { a: "in", icon: "💵", show: !!shift },
    { a: "out", icon: "💸", show: !!shift },
    { a: "shiftOut", icon: "🔄", show: !!shift },
    { a: "shiftIn", icon: "👋", show: !shift },
    { a: "close", icon: "🔒", show: true },
  ];
  return (
    <Sheet title={`🧾 ${t("title")}`} onClose={onClose}>
      <p className="m-0 rounded-xl bg-soft p-3 text-sm" data-testid="counter-who">
        {shift ? t("onShift", { name: shiftStaff ?? "—", time: time(shift.openedAt), amount: money(shift.expectedCash) }) : t("noOne")}
      </p>
      <div className="grid gap-2.5 sm:grid-cols-2">
        {items
          .filter((i) => i.show)
          .map((i) => (
            <button
              key={i.a}
              className={`flex min-h-20 items-center gap-3 rounded-2xl border-2 p-3 text-left ${i.a === "shiftIn" ? "border-brand bg-[color-mix(in_srgb,var(--brand)_8%,transparent)]" : "border-line bg-card"}`}
              onClick={() => (i.a === "close" ? onCloseCounter() : go(i.a))}
              data-testid={`counter-${i.a}`}
            >
              <span className="text-3xl" aria-hidden>
                {i.icon}
              </span>
              <span>
                <b className="block text-lg">{t(i.a === "close" ? "closeCounter" : i.a === "in" ? "cashIn" : i.a === "out" ? "cashOut" : i.a)}</b>
                <span className="text-sm text-muted">{t(`hint.${i.a}`)}</span>
              </span>
            </button>
          ))}
      </div>
    </Sheet>
  );
}
