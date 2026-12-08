"use client";
import { useFormatter, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import type { AddonId } from "@/config/pricing";
import { formatMoney, type CurrencyCode } from "@/modules/money";
import type { BillingInterval } from "@/modules/payments/billing";
import { openBillingPortal, startCheckout, type BillingResult } from "./billing-actions";

export type PlanRow = { addon: string; status: string; currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean; source: string };
export type PlanPrices = {
  pro: { month: number; year: number; trialDays: number };
  addons: { id: AddonId; sold: boolean; month: number }[];
  addonTrialDays: number;
  freeTables: number;
  freeDays: number;
  enforced: boolean;
  alwaysPaid: AddonId[];
};

/**
 * Backend Portal → Plan & add-ons: subscribe through Stripe (free trial the
 * first time), see what's on, and manage billing (card, invoices, cancel).
 */
export function PlanSection({
  outletId,
  currency,
  prices,
  rows,
  ready,
  hasCustomer,
  isDemo,
  flash,
  now,
}: {
  outletId: string;
  currency: CurrencyCode;
  prices: PlanPrices;
  rows: PlanRow[];
  ready: boolean;
  hasCustomer: boolean;
  isDemo: boolean;
  flash: "success" | "cancel" | null;
  now: string;
}) {
  const t = useTranslations("settings.plan");
  const fmt = useFormatter();
  const [interval, setInterval] = useState<BillingInterval>("month");
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(flash ? { text: t(`flash.${flash}`), bad: flash === "cancel" } : null);
  const [pending, start] = useTransition();
  const live = (r: PlanRow) => (r.status === "active" || r.status === "trialing") && (!r.currentPeriodEnd || r.currentPeriodEnd > now);
  const row = (id: string) => rows.find((r) => r.addon === id && live(r)) ?? null;
  const pro = row("all_in_pro");
  const tried = (id: string) => rows.some((r) => r.addon === id && r.source === "billing");
  const date = (iso: string) => fmt.dateTime(new Date(iso), { day: "numeric", month: "short", year: "numeric" });
  const money = (n: number) => formatMoney(n, currency);
  const canBuy = ready && !isDemo;

  const go = (p: Promise<BillingResult>) =>
    start(async () => {
      const r = await p;
      if (r.ok) window.location.href = r.url;
      else setMsg({ text: t(`errors.${r.error}`), bad: true });
    });

  function status(r: PlanRow | null) {
    if (!r) return null;
    if (r.source === "admin") return t("byAomi");
    if (!r.currentPeriodEnd) return r.status === "trialing" ? t("trialing") : t("active");
    if (r.status === "trialing") return t("trialUntil", { date: date(r.currentPeriodEnd) });
    return r.cancelAtPeriodEnd ? t("endsOn", { date: date(r.currentPeriodEnd) }) : t("renewsOn", { date: date(r.currentPeriodEnd) });
  }

  return (
    <div className="flex flex-col gap-4" data-testid="plan-section">
      {msg ? (
        <p role={msg.bad ? "alert" : "status"} className={`m-0 rounded-xl p-3 text-sm font-semibold ${msg.bad ? "bg-soft text-bad" : "bg-[color-mix(in_srgb,var(--ok)_14%,transparent)]"}`} data-testid="plan-msg">
          {msg.text}
        </p>
      ) : null}
      {!prices.enforced ? <p className="m-0 rounded-xl bg-[color-mix(in_srgb,var(--ok)_12%,transparent)] p-3 text-sm font-semibold">{t("pilot")}</p> : null}
      {!ready ? <p className="m-0 rounded-xl bg-soft p-3 text-sm">{t("soon")}</p> : null}

      {/* All-in Pro */}
      <section className="card flex flex-col gap-3 border-2 border-[color-mix(in_srgb,var(--brand)_40%,transparent)]" data-testid="plan-pro">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-extrabold">💎 {t("allIn")}</h2>
          {pro ? (
            <span className="rounded-full bg-[color-mix(in_srgb,var(--ok)_15%,transparent)] px-3 py-1 text-xs font-bold text-ok" data-testid="pro-status">
              {status(pro)}
            </span>
          ) : null}
        </div>
        <p className="m-0 text-sm text-muted">{t("proIncludes")}</p>
        {!pro ? (
          <>
            <div className="flex gap-1 self-start rounded-xl bg-soft p-1" role="radiogroup" aria-label={t("billingPeriod")}>
              {(["month", "year"] as const).map((i) => (
                <button key={i} role="radio" aria-checked={interval === i} onClick={() => setInterval(i)} className={`min-h-9 rounded-[9px] px-3 text-sm font-bold ${interval === i ? "bg-card shadow" : "text-muted"}`}>
                  {t(i === "month" ? "monthly" : "yearly")}
                  {i === "year" ? <span className="ml-1 text-ok">{t("save2")}</span> : null}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <b className="text-3xl">{money(interval === "month" ? prices.pro.month : prices.pro.year)}</b>
                <span className="text-muted"> / {t(interval === "month" ? "perMonthShort" : "perYearShort")}</span>
              </div>
              <button className="btn min-h-12 px-5 text-base" disabled={!canBuy || pending} onClick={() => go(startCheckout(outletId, "all_in_pro", interval))} data-testid="buy-pro">
                {!tried("all_in_pro") && prices.pro.trialDays > 0 ? t("startTrial", { days: prices.pro.trialDays }) : t("subscribe")}
              </button>
            </div>
            {!tried("all_in_pro") && prices.pro.trialDays > 0 ? <span className="text-xs text-muted">{t("trialNote", { days: prices.pro.trialDays })}</span> : null}
          </>
        ) : null}
      </section>

      {/* Single add-ons */}
      <section className="card flex flex-col gap-1">
        <h2 className="mb-1 text-lg font-bold">{t("addonsTitle")}</h2>
        <p className="m-0 mb-1 text-sm text-muted">{t("freeIncludes", { tables: prices.freeTables, days: prices.freeDays })}</p>
        {prices.addons.map((a) => {
          const r = row(a.id);
          const covered = !r && !!pro;
          const pilotOn = !prices.enforced && !prices.alwaysPaid.includes(a.id);
          return (
            <div key={a.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-line py-2.5" data-testid={`addon-${a.id}`}>
              <div className="min-w-0 grow basis-56">
                <b>{t(`addons.${a.id}`)}</b>
                <div className="text-sm text-muted">{a.sold ? t("perMonth", { price: money(a.month) }) : t("proOnly")}</div>
              </div>
              {r ? (
                <span className="rounded-full bg-[color-mix(in_srgb,var(--ok)_15%,transparent)] px-2.5 py-0.5 text-xs font-bold text-ok">{status(r)}</span>
              ) : covered ? (
                <span className="rounded-full bg-[color-mix(in_srgb,var(--ok)_15%,transparent)] px-2.5 py-0.5 text-xs font-bold text-ok">{t("inPro")}</span>
              ) : (
                <>
                  {pilotOn ? <span className="text-xs font-bold text-ok">{t("pilotOn")}</span> : null}
                  {a.sold ? (
                    <button className="btn btn-sec min-h-9 px-3 py-1 text-sm" disabled={!canBuy || pending} onClick={() => go(startCheckout(outletId, a.id, "month"))} data-testid={`buy-${a.id}`}>
                      {!tried(a.id) && prices.addonTrialDays > 0 ? t("tryDays", { days: prices.addonTrialDays }) : t("subscribe")}
                    </button>
                  ) : null}
                </>
              )}
            </div>
          );
        })}
      </section>

      {hasCustomer ? (
        <section className="card flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 grow basis-60">
            <b>💳 {t("manageTitle")}</b>
            <p className="m-0 text-sm text-muted">{t("manageHint")}</p>
          </div>
          <button className="btn btn-sec" disabled={!ready || pending} onClick={() => go(openBillingPortal(outletId))} data-testid="manage-billing">
            {t("manage")}
          </button>
        </section>
      ) : null}
      <p className="m-0 text-xs text-muted">{t("stripeNote")}</p>
    </div>
  );
}
