"use client";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { formatMoney, type CurrencyCode } from "@/modules/money";
import type { TodayBusiness, TodayOutlet } from "@/modules/today/data";

const REFRESH_MS = 60_000;

/** Today's sales per outlet, refreshed every minute, with a WhatsApp summary per business. */
export function TodayView({ businesses, loadedAt }: { businesses: TodayBusiness[]; loadedAt: string }) {
  const t = useTranslations("today");
  const tm = useTranslations("cashier.methods");
  const f = useFormatter();
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => document.visibilityState === "visible" && router.refresh(), REFRESH_MS);
    return () => clearInterval(id);
  }, [router]);

  const method = (m: { id: string; name: string }) => (["cash", "card", "tng", "grab", "duitnow"].includes(m.id) ? tm(m.id as "cash") : m.name || m.id);
  const change = (o: TodayOutlet) =>
    o.changePct === null ? t("noCompare") : o.changePct >= 0 ? t("up", { pct: o.changePct }) : t("down", { pct: -o.changePct });

  function summary(b: TodayBusiness): string {
    const day = f.dateTime(new Date(loadedAt), { weekday: "short", day: "numeric", month: "short" });
    const time = f.dateTime(new Date(loadedAt), { timeStyle: "short" });
    const lines = [t("wa.head", { name: b.name, day, time })];
    for (const o of b.outlets) {
      if (b.outlets.length > 1) lines.push("", `🏪 ${o.name}`);
      lines.push(t("wa.sales", { amount: formatMoney(o.sales, o.currency), n: o.receipts }));
      lines.push(t("wa.change", { text: change(o) }));
      if (o.top.length) lines.push(t("wa.top", { items: o.top.map((x) => `${x.name} ×${x.qty}`).join(", ") }));
      if (o.methods.length) lines.push(t("wa.methods", { list: o.methods.map((m) => `${method(m)} ${formatMoney(m.amount, o.currency)}`).join(" · ") }));
      if (o.open.tables) lines.push(t("wa.open", { n: o.open.tables, amount: formatMoney(o.open.amount, o.currency) }));
    }
    lines.push("", t("wa.foot"));
    return lines.join("\n");
  }

  // Grand total per currency across everything shown.
  const totals = new Map<CurrencyCode, number>();
  for (const b of businesses) for (const o of b.outlets) totals.set(o.currency, (totals.get(o.currency) ?? 0) + o.sales);

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-[560px] flex-col gap-3 bg-bg px-3.5 py-4 text-ink">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-extrabold">📱 {t("title")}</h1>
          <span className="text-xs text-muted">{t("updated", { time: f.dateTime(new Date(loadedAt), { timeStyle: "short" }) })}</span>
        </div>
        <Link href="/portal" className="btn btn-sec min-h-9 px-3 py-1 text-sm">
          {t("back")}
        </Link>
      </div>
      {businesses.length === 0 ? <p className="card m-0 text-muted">{t("none")}</p> : null}
      {totals.size && businesses.reduce((n, b) => n + b.outlets.length, 0) > 1 ? (
        <div className="card flex items-baseline justify-between gap-2 bg-[#1f1a17] text-[#f3eee9]" data-testid="today-total">
          <span className="text-sm">{t("allOutlets")}</span>
          <b className="text-2xl tabular-nums">{[...totals].map(([c, v]) => formatMoney(v, c)).join(" + ")}</b>
        </div>
      ) : null}
      {businesses.map((b) => (
        <section key={b.id} className="flex flex-col gap-2" data-testid="today-business">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold">{b.name}</h2>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(summary(b))}`}
              target="_blank"
              rel="noreferrer"
              className="btn min-h-9 bg-[#1fa855] px-3 py-1 text-sm text-white"
              data-testid="today-whatsapp"
            >
              {t("sendWhatsapp")}
            </a>
          </div>
          {b.outlets.map((o) => (
            <article key={o.id} className="card flex flex-col gap-2 p-3.5" data-testid="today-outlet">
              <div className="flex items-baseline justify-between gap-2">
                <b className="truncate">{o.name}</b>
                <Link href={`/app/o/${o.id}/reports`} className="text-xs font-bold text-brand">
                  {t("reports")} →
                </Link>
              </div>
              <div className="flex items-end justify-between gap-2">
                <b className="text-3xl tabular-nums" data-testid="today-sales">
                  {formatMoney(o.sales, o.currency)}
                </b>
                <span className={`text-sm font-bold ${o.changePct === null ? "text-muted" : o.changePct >= 0 ? "text-ok" : "text-bad"}`}>{change(o)}</span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center text-xs">
                <div className="rounded-lg bg-soft p-2">
                  <b className="block text-base tabular-nums">{o.receipts}</b>
                  {t("receipts")}
                </div>
                <div className="rounded-lg bg-soft p-2">
                  <b className="block text-base tabular-nums">{formatMoney(o.averageBill, o.currency)}</b>
                  {t("average")}
                </div>
                <div className={`rounded-lg p-2 ${o.open.tables ? "bg-[color-mix(in_srgb,var(--warn)_16%,transparent)]" : "bg-soft"}`}>
                  <b className="block text-base tabular-nums">{o.open.tables}</b>
                  {t("openTables")}
                </div>
              </div>
              <span className="text-xs text-muted">{t("lastWeek", { amount: formatMoney(o.lastWeekSales, o.currency) })}</span>
              {o.open.tables ? <span className="text-xs text-muted">{t("openAmount", { amount: formatMoney(o.open.amount, o.currency) })}</span> : null}
              {o.top.length ? (
                <p className="m-0 text-sm">
                  <span className="text-muted">{t("top")} </span>
                  {o.top.map((x) => `${x.name} ×${x.qty}`).join(" · ")}
                </p>
              ) : null}
              {o.methods.length ? (
                <p className="m-0 text-sm">
                  <span className="text-muted">{t("methods")} </span>
                  {o.methods.map((m) => `${method(m)} ${formatMoney(m.amount, o.currency)}`).join(" · ")}
                </p>
              ) : null}
            </article>
          ))}
        </section>
      ))}
      <p className="m-0 text-center text-xs text-muted">{t("tip")}</p>
    </main>
  );
}
