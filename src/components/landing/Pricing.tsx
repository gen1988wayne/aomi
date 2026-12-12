"use client";
import Link from "next/link";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { PRICING_CURRENCIES, type BillingCurrency } from "@/config/pricing";
import { ADDON_IDS, type PlanSettings } from "@/modules/plans/plans";
import { CURRENCIES, formatMoney, type CurrencyCode, type Minor } from "@/modules/money";

/** Marketing price: "RM 59" rather than "RM 59.00"; keeps sen when there are any. */
function price(amount: Minor | undefined, currency: CurrencyCode): string {
  return formatMoney(amount ?? 0, currency).replace(/\.00$/, "");
}

const FREE_LIST = ["pos", "menu", "kitchen", "tables", "points", "reports", "brand"] as const;

function Check() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-ok" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

/** Prices come from AOMI Admin (Plans & prices), passed in by the page. */
export function Pricing({ plans }: { plans: PlanSettings }) {
  const t = useTranslations("landing.pricing");
  const tAddons = useTranslations("settings.plan.addons");
  const [cur, setCur] = useState<BillingCurrency>("MYR");
  const limits = { tables: plans.limits.freeTables, days: plans.limits.freeHistoryDays };
  const proDays = plans.trials.proDays;
  const singles = ADDON_IDS.filter((id) => plans.addons[id].sold);
  const proOnly = ADDON_IDS.filter((id) => !plans.addons[id].sold);

  return (
    <>
      <div className="mb-8 flex flex-wrap items-center justify-center gap-3">
        <span className="text-sm font-semibold text-muted" id="price-currency">
          {t("currency")}
        </span>
        <div role="radiogroup" aria-labelledby="price-currency" className="inline-flex rounded-full border border-line bg-card p-1">
          {PRICING_CURRENCIES.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={cur === c}
              onClick={() => setCur(c)}
              className={`min-h-9 rounded-full px-4 text-sm font-bold ${cur === c ? "bg-ink text-bg" : "text-muted hover:text-ink"}`}
            >
              {CURRENCIES[c].symbol === c ? c : `${CURRENCIES[c].symbol} · ${c}`}
            </button>
          ))}
        </div>
      </div>

      <div className="mx-auto grid max-w-4xl gap-5 md:grid-cols-2">
        <div className="card flex flex-col p-7">
          <h3 className="text-xl font-bold">{t("freeName")}</h3>
          <p className="mt-1 text-sm text-muted">{t("freeSub")}</p>
          <p className="my-5 text-5xl font-extrabold">{price(0, cur)}</p>
          <ul className="grid gap-2.5">
            {FREE_LIST.map((k) => (
              <li key={k} className="flex gap-2">
                <Check />
                {t(`freeList.${k}`, limits)}
              </li>
            ))}
          </ul>
          <div className="grow" />
          <Link href="/signup" className="btn btn-sec mt-7 min-h-12 w-full rounded-[14px]">
            {t("freeCta")}
          </Link>
        </div>

        <div className="card relative flex flex-col border-2 border-brand p-7 shadow-lg">
          <span className="absolute -top-3 right-6 rounded-full bg-brand px-3 py-1 text-xs font-bold text-brand-ink">
            {t("proBadge")} · {t("proTrial", { days: proDays })}
          </span>
          <h3 className="text-xl font-bold">{t("proName")}</h3>
          <p className="mt-1 text-sm text-muted">{t("proSub")}</p>
          <p className="mt-5 text-5xl font-extrabold">
            {price(plans.pro.monthly[cur], cur)}
            <span className="text-lg font-bold text-muted">{t("perMonth")}</span>
          </p>
          <p className="mt-1 mb-5 text-sm text-muted">{t("proYear", { year: price(plans.pro.yearly[cur], cur) })}</p>
          <ul className="grid gap-2.5">
            {ADDON_IDS.map((id) => (
              <li key={id} className="flex flex-wrap items-center gap-x-2">
                <Check />
                {tAddons(id)}
                {proOnly.includes(id) && (
                  <span className="rounded-full bg-[color-mix(in_srgb,var(--brand)_8%,transparent)] px-2 py-0.5 text-xs font-bold text-brand">
                    {t("proOnly")}
                  </span>
                )}
              </li>
            ))}
          </ul>
          <div className="grow" />
          <Link href="/signup" className="btn mt-7 min-h-12 w-full rounded-[14px]">
            {t("proCta", { days: proDays })}
          </Link>
        </div>
      </div>

      <div className="mx-auto mt-10 max-w-4xl">
        <h3 className="mb-3 text-center font-bold">{t("addonsTitle")}</h3>
        <ul className="overflow-hidden rounded-[14px] border border-line bg-card">
          {singles.map((id) => (
            <li key={id} className="flex items-center justify-between gap-4 border-b border-line px-5 py-3 last:border-b-0">
              <span>{tAddons(id)}</span>
              <span className="shrink-0 font-bold">{t("addonPrice", { price: price(plans.addons[id].monthly[cur], cur) })}</span>
            </li>
          ))}
        </ul>
        {proOnly.length > 0 && (
          <p className="mt-4 text-center text-sm font-semibold text-pretty">
            {t("proOnlyNote", { names: proOnly.map((id) => tAddons(id)).join(", ") })}
          </p>
        )}
        <p className="mt-2 text-center text-sm text-pretty text-muted">{t("note")}</p>
      </div>
    </>
  );
}
