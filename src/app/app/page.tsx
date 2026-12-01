import Link from "next/link";
import { redirect } from "next/navigation";
import type { CSSProperties } from "react";
import { getTranslations } from "next-intl/server";
import { TopBar } from "@/components/TopBar";
import { signOut } from "@/app/actions";
import { createClient } from "@/lib/supabase/server";
import { SetupChecklist } from "@/components/SetupChecklist";
import { TellAomi } from "@/components/TellAomi";
import { tabsFor, type OwnerTab } from "@/components/owner-tabs";
import { isCrewOnlyEmail } from "@/modules/admin/roles";
import { mediaUrl } from "@/modules/media/media";
import { formatMoney } from "@/modules/money";
import { loadSetupFacts } from "@/modules/setup/data";
import { getCurrentUser, listMyBusinesses } from "@/modules/tenancy/data";
import { can } from "@/modules/tenancy/roles";
import { loadToday, type TodayOutlet } from "@/modules/today/data";

const TILE_ICON: Record<OwnerTab, string> = { cashier: "🧾", menu: "📋", tables: "🔳", kitchen: "👨‍🍳", members: "⭐", reports: "📊", settings: "⚙️" };

export default async function OwnerHome() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/app");
  // AOMI crew logins have no café: send them to the crew console.
  if (isCrewOnlyEmail(user.email)) redirect("/crew");
  const businesses = await listMyBusinesses(user.id);
  if (businesses.length === 0) redirect("/onboarding");

  const db = (await createClient())!;
  const outletIds = businesses.flatMap((b) => b.outlets.map((o) => o.id));
  const first = businesses[0]?.outlets[0];
  const [t, tr, tc, tabs, profile, brands, today, facts] = await Promise.all([
    getTranslations("dashboard"),
    getTranslations("roles"),
    getTranslations("common"),
    getTranslations("owner.tabs"),
    db.from("profiles").select("display_name").eq("id", user.id).maybeSingle(),
    outletIds.length ? db.from("outlets").select("id, brand_color, logo_path").in("id", outletIds) : Promise.resolve({ data: [] }),
    loadToday(user.id),
    first ? loadSetupFacts(first.id) : Promise.resolve(null),
  ]);
  const brand = new Map((brands.data ?? []).map((o) => [o.id, o as { id: string; brand_color: string; logo_path: string | null }]));
  const todayBy = new Map<string, TodayOutlet>(today.flatMap((b) => b.outlets.map((o) => [o.id, o] as const)));
  const name = (profile.data?.display_name as string | undefined)?.trim() || (user.email ?? "").split("@")[0];
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: "Asia/Kuala_Lumpur" }).format(new Date()));
  const greeting = t(hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening", { name });
  const canSeeSales = businesses.some((b) => can(b.role, "reports.view"));

  return (
    <>
      <TopBar>
        <form action={signOut}>
          <button className="btn btn-sec min-h-9 px-3 py-1.5 text-sm">{tc("signOut")}</button>
        </form>
      </TopBar>
      <main className="mx-auto grid w-full max-w-[1320px] gap-5 px-[max(3vw,14px)] py-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <section className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-wrap items-end justify-between gap-3 rounded-[18px] bg-[linear-gradient(135deg,color-mix(in_srgb,var(--brand)_16%,transparent),color-mix(in_srgb,var(--ok)_10%,transparent))] p-5">
            <div>
              <h1 className="text-2xl font-extrabold sm:text-3xl" data-testid="greeting">
                {greeting} 👋
              </h1>
              <p className="m-0 mt-1 text-muted">{t("lead")}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {canSeeSales ? (
                <Link href="/app/today" className="btn btn-sec" data-testid="today-link">
                  📱 {t("today")}
                </Link>
              ) : null}
              <Link href="/onboarding" className="btn btn-sec">
                + {t("createBusiness")}
              </Link>
            </div>
          </div>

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
                    {t("outlets", { count: b.outlets.length })} · {t("yourRole", { role: tr(b.role) })}
                  </span>
                </div>
              </div>

              {b.outlets.map((o) => {
                const x = todayBy.get(o.id);
                const allowed = tabsFor(b.role);
                const main: OwnerTab = allowed.includes("cashier") ? "cashier" : allowed[0];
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
                          <span className="text-sm text-muted">{o.currency === "MYR" ? "RM" : o.currency}</span>
                        )}
                      </div>
                      {main ? (
                        <Link href={`/app/o/${o.id}/${main}`} className="btn min-h-12 w-full px-5 text-base sm:w-auto" data-testid="open-main">
                          {TILE_ICON[main]} {t(main === "cashier" ? "openCashier" : "openScreen", { screen: tabs(main) })} →
                        </Link>
                      ) : null}
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
                      {allowed.map((k) => (
                        <Link
                          key={k}
                          href={`/app/o/${o.id}/${k}`}
                          className="flex items-start gap-2.5 rounded-xl border border-line bg-bg p-3 transition-colors hover:border-[var(--brand)] hover:bg-[color-mix(in_srgb,var(--brand)_6%,transparent)]"
                          data-testid={`tile-${k}`}
                        >
                          <span className="text-2xl leading-none" aria-hidden>
                            {TILE_ICON[k]}
                          </span>
                          <span className="min-w-0">
                            <b className="block leading-tight">{tabs(k)}</b>
                            <span className="text-[13px] leading-snug text-muted">{t(`tileHint.${k}`)}</span>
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
