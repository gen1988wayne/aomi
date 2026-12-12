import Link from "next/link";
import type { CSSProperties } from "react";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { SetupChecklist } from "@/components/SetupChecklist";
import { TellAomi } from "@/components/TellAomi";
import { requirePortal } from "@/modules/accounts/portal-access";
import type { PortalSection } from "@/modules/portal/links";
import { mediaUrl } from "@/modules/media/media";
import { CURRENCIES, currencyOr, formatMoney } from "@/modules/money";
import { loadSetupFacts } from "@/modules/setup/data";
import { loadToday, type TodayOutlet } from "@/modules/today/data";
import { consolidatedDueDay, consolidatedReminder, invoiceCountry } from "@/modules/einvoice";

const PORTAL_TILES: { key: string; icon: string; section?: PortalSection }[] = [
  { key: "menu", icon: "📋" },
  { key: "features", icon: "🎛", section: "features" },
  { key: "staff", icon: "👥", section: "staff" },
  { key: "taxes", icon: "🧮", section: "taxes" },
  { key: "payments", icon: "💳", section: "payments" },
  { key: "business", icon: "🏪", section: "business" },
  { key: "branding", icon: "🎨", section: "branding" },
  { key: "popups", icon: "📣", section: "popups" },
  { key: "reports", icon: "📊" },
  { key: "plan", icon: "💎", section: "plan" },
];

/** Backend Portal home: the owner's outlets, today's numbers, and the settings that run the business. */
export default async function PortalHome() {
  const { userId, email, businesses, portal } = await requirePortal("/portal");
  const ownerOnly = new Set(["staff", "plan"]);
  const user = { id: userId, email };

  const db = (await createClient())!;
  const outletIds = businesses.flatMap((b) => b.outlets.map((o) => o.id));
  const first = businesses[0]?.outlets[0];
  const [t, tp, tc, profile, brands, today, facts, pendingInv] = await Promise.all([
    getTranslations("dashboard"),
    getTranslations("portal"),
    getTranslations("common"),
    db.from("profiles").select("display_name").eq("id", user.id).maybeSingle(),
    outletIds.length ? db.from("outlets").select("id, name, brand_color, logo_path, currency, timezone, einvoice_on").in("id", outletIds) : Promise.resolve({ data: [] }),
    loadToday(user.id),
    first ? loadSetupFacts(first.id) : Promise.resolve(null),
    outletIds.length ? db.from("invoice_requests").select("outlet_id").eq("status", "new").in("outlet_id", outletIds).limit(500) : Promise.resolve({ data: [] }),
  ]);
  // e-Invoice to-dos: requests waiting to be issued, and (Malaysia, 1st–7th) last month's consolidated e-Invoice.
  const pendingBy = new Map<string, number>();
  for (const r of (pendingInv.data ?? []) as { outlet_id: string }[]) pendingBy.set(r.outlet_id, (pendingBy.get(r.outlet_id) ?? 0) + 1);
  const invoiceTodos = ((brands.data ?? []) as { id: string; name: string; currency: string; timezone: string; einvoice_on: boolean }[])
    .filter((o) => o.einvoice_on && invoiceCountry(o.currency))
    .map((o) => {
      const due = invoiceCountry(o.currency) === "MY" ? consolidatedReminder(o.timezone) : null;
      return { id: o.id, name: o.name, pending: pendingBy.get(o.id) ?? 0, due };
    })
    .filter((o) => o.pending > 0 || o.due);
  const brand = new Map((brands.data ?? []).map((o) => [o.id, o as { id: string; brand_color: string; logo_path: string | null }]));
  const todayBy = new Map<string, TodayOutlet>(today.flatMap((b) => b.outlets.map((o) => [o.id, o] as const)));
  const name = portal.name || (profile.data?.display_name as string | undefined)?.trim() || (user.email ?? "").split("@")[0];
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: "Asia/Kuala_Lumpur" }).format(new Date()));
  const greeting = t(hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening", { name });

  return (
    <>
      <main className="mx-auto grid w-full max-w-[1320px] gap-5 px-[max(3vw,14px)] py-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <section className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-wrap items-end justify-between gap-3 rounded-[18px] bg-[linear-gradient(135deg,color-mix(in_srgb,var(--brand)_16%,transparent),color-mix(in_srgb,var(--ok)_10%,transparent))] p-5">
            <div>
              <h1 className="text-2xl font-extrabold sm:text-3xl" data-testid="greeting">
                {greeting} 👋
              </h1>
              <p className="m-0 mt-1 text-muted">{tp("lead")}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link href="/portal/today" className="btn btn-sec" data-testid="today-link">
                📱 {t("today")}
              </Link>
              <Link href="/onboarding" className="btn btn-sec">
                + {t("createBusiness")}
              </Link>
            </div>
          </div>

          {invoiceTodos.map((o) => (
            <Link
              key={o.id}
              href={`/portal/o/${o.id}/settings?s=einvoice`}
              className="flex flex-col gap-0.5 rounded-[14px] border border-[color-mix(in_srgb,var(--warn)_45%,transparent)] bg-[color-mix(in_srgb,var(--warn)_12%,transparent)] px-4 py-3 text-sm"
              data-testid="einvoice-todo"
            >
              <b>🧾 {o.name}</b>
              {o.pending > 0 && <span>{tp("einvoicePending", { count: o.pending })}</span>}
              {o.due && <span>{tp("einvoiceDue", { month: new Date(`${o.due}-01T00:00:00Z`), date: new Date(`${consolidatedDueDay(o.due)}T00:00:00Z`) })}</span>}
            </Link>
          ))}

          {businesses.map((b) => (
            <article key={b.id} className="flex flex-col gap-3" data-testid="business-card">
              <div className="flex items-center gap-3">
                {(() => {
                  const o = b.outlets[0] ? brand.get(b.outlets[0].id) : undefined;
                  const logo = mediaUrl(o?.logo_path);
                  return (
                    <div
                      className="grid size-12 flex-none place-items-center rounded-[14px] bg-cover bg-center text-xl font-extrabold text-white shadow-sm"
                      style={{ background: logo ? `center / cover url("${logo}")` : o?.brand_color ?? "var(--brand)" }}
                      aria-hidden
                    >
                      {logo ? "" : b.name.slice(0, 1).toUpperCase()}
                    </div>
                  );
                })()}
                <div className="min-w-0 grow">
                  <h2 className="truncate text-xl font-bold">{b.name}</h2>
                  <span className="text-sm text-muted">
                    {t("outlets", { count: b.outlets.length })}
                  </span>
                </div>
              </div>

              {b.outlets.map((o) => {
                const x = todayBy.get(o.id);
                const color = brand.get(o.id)?.brand_color;
                return (
                  <div
                    key={o.id}
                    className="card flex flex-col gap-4 border-t-4"
                    style={{ borderTopColor: color ?? "var(--brand)", "--brand": color } as CSSProperties}
                    data-testid="outlet-card"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <b className="block truncate text-lg">🏪 {o.name}</b>
                        {x ? (
                          <span className="text-sm text-muted" data-testid="outlet-today">
                            {t("todayLine", { amount: formatMoney(x.sales, x.currency), bills: x.receipts })}
                            {x.open.tables ? ` · ${t("openLine", { n: x.open.tables })}` : ""}
                          </span>
                        ) : (
                          <span className="text-sm text-muted">{CURRENCIES[currencyOr(o.currency)].symbol}</span>
                        )}
                      </div>
                      <Link href={`/app/o/${o.id}/cashier`} className="btn min-h-12 w-full px-5 text-base sm:w-auto" data-testid="open-main">
                        ☕ {tp("openCafe")} →
                      </Link>
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
                      {PORTAL_TILES.filter((k) => (k.key !== "staff" || !b.isDemo) && (portal.role === "owner" || !ownerOnly.has(k.key))).map((k) => (
                        <Link
                          key={k.key}
                          href={k.section ? `/portal/o/${o.id}/settings?s=${k.section}` : `/portal/o/${o.id}/${k.key}`}
                          className="flex items-start gap-2.5 rounded-xl border border-line bg-bg p-3 transition-colors hover:border-[var(--brand)] hover:bg-[color-mix(in_srgb,var(--brand)_6%,transparent)]"
                          data-testid={`tile-${k.key}`}
                        >
                          <span className="text-2xl leading-none" aria-hidden>
                            {k.icon}
                          </span>
                          <span className="min-w-0">
                            <b className="block leading-tight">{tp(`item.${k.key}`)}</b>
                            <span className="text-[13px] leading-snug text-muted">{tp(`tile.${k.key}`)}</span>
                          </span>
                        </Link>
                      ))}
                    </div>
                  </div>
                );
              })}
            </article>
          ))}
        </section>

        <aside className="flex h-fit flex-col gap-4">
          {first && facts ? <SetupChecklist outletId={first.id} facts={facts} alwaysShow narrow /> : null}
          <TellAomi businessId={businesses[0]?.id ?? null} page="dashboard" />
          <section className="card flex flex-col gap-2">
            <h2 className="text-lg font-bold">💡 {t("helpTitle")}</h2>
            <p className="m-0 text-sm text-muted">{t("helpText")}</p>
            <div className="flex flex-wrap gap-2">
              <Link href="/help" className="btn btn-sec min-h-9 px-3 py-1 text-sm">
                {tc("helpCentre")}
              </Link>
              <Link href="/help/getting-started" className="btn btn-sec min-h-9 px-3 py-1 text-sm">
                {t("startGuide")}
              </Link>
            </div>
          </section>
        </aside>
      </main>
    </>
  );
}
