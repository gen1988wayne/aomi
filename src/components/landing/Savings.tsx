"use client";
import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { CURRENCIES, formatMoneyShort, toDecimalString, type CurrencyCode } from "@/modules/money";
import { commissionCost, EXAMPLE_RATE_BP, EXAMPLE_SALES, parseRate, parseWholeAmount } from "@/modules/landing/savings";

/** Calculator currencies (the outlet currencies AOMI supports). */
const CALC_CURRENCIES = ["MYR", "USD", "THB", "IDR", "VND"] as const satisfies readonly CurrencyCode[];

/** Starting currency for each page language. */
const LOCALE_CURRENCY: Record<string, CurrencyCode> = { th: "THB", id: "IDR", vi: "VND" };

/** Whole amount for the input box, grouped the local way ("10,000", "30.000.000"). */
function wholeText(minor: number, currency: CurrencyCode): string {
  const c = CURRENCIES[currency];
  const whole = c.minorDigits === 2 ? toDecimalString(minor, currency).split(".")[0] : String(minor);
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, c.group);
}

/**
 * "How much do app commissions cost you?": monthly app sales × commission,
 * shown per month and per year in the visitor's currency (AOMI takes 0%).
 */
export function Savings() {
  const t = useTranslations("landing.calc");
  const locale = useLocale();
  const id = useId();
  const [currency, setCurrency] = useState<CurrencyCode>(LOCALE_CURRENCY[locale] ?? "MYR");
  const [sales, setSales] = useState(() => wholeText(EXAMPLE_SALES[LOCALE_CURRENCY[locale] ?? "MYR"], LOCALE_CURRENCY[locale] ?? "MYR"));
  const [rate, setRate] = useState(String(EXAMPLE_RATE_BP / 100));

  const result = useMemo(() => {
    const amount = parseWholeAmount(sales, currency);
    const bp = parseRate(rate);
    return amount === null || bp === null ? null : commissionCost(amount, bp);
  }, [sales, rate, currency]);

  const changeCurrency = (next: CurrencyCode) => {
    setCurrency(next);
    setSales(wholeText(EXAMPLE_SALES[next], next));
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
      <div className="card grid content-start gap-4 p-6">
        <label className="field" htmlFor={`${id}-cur`}>
          {t("currency")}
          <select id={`${id}-cur`} className="inp" value={currency} onChange={(e) => changeCurrency(e.target.value as CurrencyCode)}>
            {CALC_CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {CURRENCIES[c].symbol === c ? c : `${CURRENCIES[c].symbol} · ${c}`}
              </option>
            ))}
          </select>
        </label>
        <label className="field" htmlFor={`${id}-sales`}>
          {t("sales")}
          <div className="relative">
            <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 font-semibold text-muted">{CURRENCIES[currency].symbol}</span>
            <input
              id={`${id}-sales`}
              className="inp pl-12 text-lg font-bold text-ink"
              inputMode="numeric"
              autoComplete="off"
              value={sales}
              onChange={(e) => setSales(e.target.value)}
            />
          </div>
        </label>
        <label className="field" htmlFor={`${id}-rate`}>
          {t("rate")}
          <div className="relative">
            <input
              id={`${id}-rate`}
              className="inp pr-10 text-lg font-bold text-ink"
              inputMode="decimal"
              autoComplete="off"
              value={rate}
              onChange={(e) => setRate(e.target.value)}
            />
            <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 font-semibold text-muted">%</span>
          </div>
        </label>
      </div>

      <div className="flex flex-col justify-center rounded-[14px] bg-ink p-6 text-bg" aria-live="polite">
        {result ? (
          <>
            <p className="text-sm font-semibold opacity-80">{t("youPay")}</p>
            <p className="mt-1 text-[clamp(32px,5vw,48px)] leading-tight font-extrabold whitespace-nowrap">
              {formatMoneyShort(result.monthly, currency)}{" "}
              <span className="text-lg font-bold opacity-80">{t("perMonth")}</span>
            </p>
            <p className="mt-1 opacity-90">{t("perYear", { amount: formatMoneyShort(result.yearly, currency) })}</p>
            <div className="mt-6 rounded-xl bg-bg/10 p-4">
              <p className="text-lg font-extrabold">{t("keep")}</p>
              <p className="mt-1 opacity-90">{t("keepBody")}</p>
            </div>
            <Link href="/signup" className="btn mt-6 min-h-12 self-start rounded-[14px] px-6">
              {t("cta")}
            </Link>
          </>
        ) : (
          <p className="text-lg font-semibold">{t("invalid")}</p>
        )}
      </div>
      <p className="text-sm text-pretty text-muted lg:col-span-2">{t("note")}</p>
    </div>
  );
}
