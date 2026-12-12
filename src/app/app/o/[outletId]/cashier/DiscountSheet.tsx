"use client";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Sheet as Dialog } from "@/components/Sheet";
import { CURRENCIES, formatMoney, manualDiscountFor, percentToBp, toDecimalString, toMinor, type CurrencyCode } from "@/modules/money";
import type { TillDiscount } from "./actions";

const QUICK_PERCENT = [5, 10, 15, 20, 50, 100];
const REASONS = ["staff", "family", "regular", "complaint", "promo"] as const;

/** Manual discount at the till: % or amount off, a reason, and a manager's PIN for cashiers and waiters. */
export function DiscountSheet({
  currency,
  subtotal,
  current,
  needsPin,
  error,
  onApply,
  onRemove,
  onClose,
}: {
  currency: CurrencyCode;
  subtotal: number;
  current: TillDiscount | null;
  needsPin: boolean;
  /** Shown at the top, e.g. "Wrong PIN" after a payment try. */
  error?: string | null;
  onApply: (d: TillDiscount) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const t = useTranslations("cashier.discount");
  const tc = useTranslations("common");
  const tm = useTranslations("cashier");
  const [kind, setKind] = useState<"percent" | "amount">(current?.kind ?? "percent");
  const [value, setValue] = useState(current ? (current.kind === "percent" ? String(current.value / 100) : toDecimalString(current.value, currency)) : "");
  const [reason, setReason] = useState(current?.reason ?? "");
  const [pin, setPin] = useState("");

  let parsed: number | null = null;
  try {
    parsed = value.trim() ? (kind === "percent" ? percentToBp(value) : toMinor(value, currency)) : null;
  } catch {
    parsed = null;
  }
  const valid = parsed !== null && parsed > 0;
  const amount = valid ? manualDiscountFor(subtotal, { kind, value: parsed! }) : 0;
  const ready = valid && reason.trim().length > 0 && (!needsPin || /^[0-9]{4,6}$/.test(pin));

  return (
    <Dialog
      title={t("title")}
      onClose={onClose}
      footer={
        <>
          {current ? (
            <button className="btn btn-sec text-bad" onClick={onRemove}>
              {t("remove")}
            </button>
          ) : null}
          <div className="grow" />
          <button className="btn btn-sec" onClick={onClose}>
            {tc("cancel")}
          </button>
          <button
            className="btn"
            disabled={!ready}
            onClick={() => onApply({ kind, value: parsed!, reason: reason.trim().slice(0, 120), pin: needsPin ? pin : null })}
          >
            {t("apply")}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {error ? (
          <p role="alert" className="m-0 font-semibold text-bad">
            {error}
          </p>
        ) : null}
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={t("kind")}>
          {(["percent", "amount"] as const).map((k) => (
            <button
              key={k}
              role="radio"
              aria-checked={kind === k}
              onClick={() => {
                setKind(k);
                setValue("");
              }}
              className={`min-h-12 rounded-xl border-2 font-bold ${kind === k ? "border-brand bg-[color-mix(in_srgb,var(--brand)_10%,transparent)] text-brand" : "border-line bg-card"}`}
            >
              {k === "percent" ? t("percentOff") : t("amountOff", { symbol: CURRENCIES[currency].symbol })}
            </button>
          ))}
        </div>
        <label className="field">
          {kind === "percent" ? t("percentLabel") : t("amountLabel", { symbol: CURRENCIES[currency].symbol })}
          <input className="inp text-lg" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} autoFocus />
        </label>
        {kind === "percent" ? (
          <div className="flex flex-wrap gap-2">
            {QUICK_PERCENT.map((p) => (
              <button key={p} className="btn btn-sec min-h-10 px-3 py-1" onClick={() => setValue(String(p))}>
                {p}%
              </button>
            ))}
          </div>
        ) : null}
        {value.trim() && !valid ? <p className="m-0 text-sm font-semibold text-bad">{tm("errors.amount")}</p> : null}

        <div className="flex flex-col gap-1.5">
          <b className="text-sm">{t("reason")}</b>
          <div className="flex flex-wrap gap-2">
            {REASONS.map((r) => (
              <button
                key={r}
                aria-pressed={reason === t(`reasons.${r}`)}
                className={`btn min-h-10 px-3 py-1 ${reason === t(`reasons.${r}`) ? "" : "btn-sec"}`}
                onClick={() => setReason(t(`reasons.${r}`))}
              >
                {t(`reasons.${r}`)}
              </button>
            ))}
          </div>
          <input className="inp" maxLength={120} placeholder={t("reasonPlaceholder")} aria-label={t("reason")} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>

        {needsPin ? (
          <label className="field">
            {tm("managerPin")}
            <input
              className="inp text-lg tracking-[0.3em]"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={6}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/[^0-9]/g, ""))}
            />
            <span className="text-xs font-normal">{t("pinHint")}</span>
          </label>
        ) : null}

        {valid ? (
          <p className="m-0 rounded-xl bg-soft p-3 text-[15px]" aria-live="polite">
            {t("preview", { amount: formatMoney(amount, currency) })}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}
