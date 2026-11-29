import Link from "next/link";
import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { TopBar } from "@/components/TopBar";
import { ADDONS, ALL_IN_PRO, FREE_PLAN, TRIAL_DAYS, type AddonId } from "@/config/pricing";
import { formatMoney, type CurrencyCode, type Minor } from "@/modules/money";

/** Marketing price: "RM 59" rather than "RM 59.00"; keeps sen when there are any. */
function price(amount: Minor | undefined, currency: CurrencyCode): string {
  return formatMoney(amount ?? 0, currency).replace(/\.00$/, "");
}

const FEATURES = ["qr", "pos", "kitchen", "menu", "print", "reports", "offline", "brand", "staff"] as const;
const STEPS = ["s1", "s2", "s3", "s4"] as const;
const FREE_LIST = ["pos", "menu", "kitchen", "tables", "points", "reports", "brand"] as const;
const FAQ = [1, 2, 3, 4, 5] as const;

/** Simple line icons (24px, stroke = currentColor). */
const ICONS: Record<(typeof FEATURES)[number], ReactNode> = {
  qr: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3" />
    </>
  ),
  pos: (
    <>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M7 20h10M12 16v4M7 8h6M7 12h3" />
    </>
  ),
  kitchen: (
    <>
      <path d="M6 13.87A4 4 0 0 1 7.41 6a5.11 5.11 0 0 1 9.18 0A4 4 0 0 1 18 13.87V21H6Z" />
      <path d="M6 17h12" />
    </>
  ),
  menu: (
    <>
      <path d="M4 5h16M4 12h16M4 19h10" />
    </>
  ),
  print: (
    <>
      <path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
      <rect x="6" y="14" width="12" height="7" />
    </>
  ),
  reports: (
    <>
      <path d="M3 3v18h18" />
      <path d="M7 15l4-4 3 3 5-6" />
    </>
  ),
  offline: (
    <>
      <path d="M2 8.8a15 15 0 0 1 20 0M5 12.4a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0" />
      <path d="M12 20h.01" />
    </>
  ),
  brand: (
    <>
      <circle cx="13.5" cy="6.5" r="1.5" />
      <circle cx="17.5" cy="10.5" r="1.5" />
      <circle cx="8.5" cy="7.5" r="1.5" />
      <path d="M12 2a10 10 0 0 0 0 20c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1.1.9-2 2-2h2.4A5.6 5.6 0 0 0 22 9.8C22 5.5 17.5 2 12 2Z" />
    </>
  ),
  staff: (
    <>
      <circle cx="9" cy="7" r="4" />
      <path d="M2 21v-1a7 7 0 0 1 14 0v1M16 3.13a4 4 0 0 1 0 7.75M22 21v-1a7 7 0 0 0-4-6.3" />
    </>
  ),
};

function Icon({ children, className = "size-6" }: { children: ReactNode; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {children}
    </svg>
  );
}

function Check() {
  return (
    <Icon className="mt-0.5 size-5 shrink-0 text-ok">
      <path d="M20 6 9 17l-5-5" />
    </Icon>
  );
}

function Section({ id, className = "", children }: { id?: string; className?: string; children: ReactNode }) {
  return (
    <section id={id} className={`scroll-mt-16 ${className}`}>
      <div className="mx-auto max-w-[1180px] px-[max(5vw,16px)] py-[clamp(48px,8vw,96px)]">{children}</div>
    </section>
  );
}

function SectionHead({ title, lead }: { title: string; lead?: string }) {
  return (
    <div className="mx-auto mb-10 max-w-2xl text-center">
      <h2 className="text-[clamp(26px,4vw,38px)] leading-tight font-extrabold text-balance">{title}</h2>
      {lead && <p className="mt-3 text-lg text-pretty text-muted">{lead}</p>}
    </div>
  );
}

/** CSS-only preview: customer phone order page next to a kitchen ticket. */
async function HeroPreview() {
  const t = await getTranslations("landing.mock");
  const items: [string, Minor][] = [
    [t("latte"), 1190],
    [t("nasi"), 1590],
    [t("kaya"), 650],
  ];
  const total = items.reduce((s, [, p]) => s + p, 0);
  return (
    <div aria-hidden="true" className="relative mx-auto w-full max-w-[420px] pb-24 select-none">
      <div className="absolute -inset-6 -z-10 rounded-[40px] bg-[radial-gradient(circle_at_30%_20%,color-mix(in_srgb,var(--brand)_22%,transparent),transparent_70%)]" />
      <div className="mx-auto w-[260px] rounded-[36px] border-[10px] border-ink bg-card p-3 shadow-2xl">
        <div className="mb-3 h-20 rounded-2xl bg-[linear-gradient(135deg,var(--brand),#f2a65a)]" />
        <div className="mb-2 flex items-center justify-between text-xs font-bold">
          <span>AOMI Cafe</span>
          <span className="rounded-full bg-soft px-2 py-0.5 text-muted">{t("table")}</span>
        </div>
        <ul className="grid gap-2">
          {items.map(([name, p]) => (
            <li key={name} className="flex items-center gap-2 rounded-xl border border-line p-2 text-xs">
              <span className="size-8 shrink-0 rounded-lg bg-soft" />
              <span className="grow leading-tight font-semibold">{name}</span>
              <span className="whitespace-nowrap text-muted">{price(p, "MYR")}</span>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex items-center justify-between rounded-xl bg-brand px-3 py-2.5 text-xs font-bold text-brand-ink">
          <span>{t("order")}</span>
          <span className="whitespace-nowrap">{formatMoney(total, "MYR")}</span>
        </div>
      </div>
      <div className="absolute right-0 bottom-0 w-[170px] rotate-3 rounded-2xl bg-[#141211] p-3 text-xs text-[#f3eee9] shadow-xl sm:-right-6">
        <div className="mb-2 flex items-center justify-between">
          <b>{t("kitchen")}</b>
          <span className="rounded-full bg-brand px-2 py-0.5 text-[10px] font-bold text-white">{t("new")}</span>
        </div>
        <p className="font-bold">{t("table")}</p>
        <p className="text-[#a99f97]">1× {t("latte")}</p>
        <p className="text-[#a99f97]">1× {t("nasi")}</p>
        <p className="text-[#a99f97]">1× {t("kaya")}</p>
      </div>
    </div>
  );
}

export default async function Home() {
  const [tHome, t] = await Promise.all([getTranslations("home"), getTranslations("landing")]);
  const tAddons = await getTranslations("settings.plan.addons");
  const limits = { tables: FREE_PLAN.maxTables, days: FREE_PLAN.reportHistoryDays };

  return (
    <>
      <TopBar>
        <nav className="hidden items-center gap-1 text-sm font-bold text-muted lg:flex">
          <a href="#features" className="px-2 hover:text-ink">
            {t("nav.features")}
          </a>
          <a href="#how" className="px-2 hover:text-ink">
            {t("nav.howItWorks")}
          </a>
          <a href="#pricing" className="px-2 hover:text-ink">
            {t("nav.pricing")}
          </a>
          <a href="#faq" className="px-2 hover:text-ink">
            {t("nav.faq")}
          </a>
        </nav>
        <Link href="/login" className="btn btn-sec min-h-9 px-3 py-1.5 text-sm">
          {tHome("signIn")}
        </Link>
        <Link href="/signup" className="btn hidden min-h-9 px-3 py-1.5 text-sm sm:inline-flex">
          {tHome("getStarted")}
        </Link>
      </TopBar>

      <main className="overflow-x-clip">
        {/* Hero */}
        <div className="mx-auto grid max-w-[1180px] items-center gap-12 px-[max(5vw,16px)] py-[clamp(36px,7vw,88px)] lg:grid-cols-[1.1fr_1fr]">
          <div>
            <span className="inline-block rounded-full bg-soft px-3 py-1 text-sm font-bold text-brand">{t("badge")}</span>
            <h1 className="mt-4 text-[clamp(32px,5.5vw,56px)] leading-[1.08] font-extrabold tracking-tight text-balance">
              {tHome("title")}
            </h1>
            <p className="mt-4 max-w-[52ch] text-lg text-pretty text-muted">{tHome("lead", { tables: FREE_PLAN.maxTables })}</p>

            <h2 className="mt-7 mb-2 text-sm font-semibold text-muted">{tHome("chooseLabel")}</h2>
            <div className="grid max-w-xl gap-3 sm:grid-cols-2">
              <Link href="/signup" className="rounded-[14px] border-2 border-brand bg-card p-4 text-left hover:shadow-md">
                <b className="block">{tHome("fnb")}</b>
                <span className="text-sm text-muted">{tHome("fnbSub")}</span>
              </Link>
              <div aria-disabled="true" className="rounded-[14px] border-2 border-line bg-card p-4 text-left opacity-55">
                <b className="block">{tHome("shop")}</b>
                <span className="text-sm text-muted">{tHome("shopSub")}</span>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Link href="/signup" className="btn min-h-14 rounded-[14px] px-6 text-lg">
                {tHome("getStarted")}
              </Link>
              <a href="#how" className="btn btn-sec min-h-14 rounded-[14px] px-6 text-lg">
                {t("nav.howItWorks")}
              </a>
            </div>
            <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold text-muted">
              {(["free", "noCard", "langs"] as const).map((k) => (
                <li key={k} className="flex items-center gap-1.5">
                  <Check />
                  {t(`trust.${k}`)}
                </li>
              ))}
            </ul>
          </div>
          <HeroPreview />
        </div>

        {/* 0% commission */}
        <div className="bg-ink text-bg">
          <div className="mx-auto flex max-w-[1180px] flex-col items-start gap-3 px-[max(5vw,16px)] py-8 md:flex-row md:items-center md:gap-8">
            <p className="shrink-0 text-[clamp(24px,3.5vw,32px)] font-extrabold">{t("commission.title")}</p>
            <p className="text-pretty opacity-80">{t("commission.body")}</p>
          </div>
        </div>

        {/* Features */}
        <Section id="features">
          <SectionHead title={t("features.title")} lead={t("features.lead")} />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((k) => (
              <article key={k} className="card">
                <span className="mb-3 grid size-11 place-items-center rounded-xl bg-soft text-brand">
                  <Icon>{ICONS[k]}</Icon>
                </span>
                <h3 className="text-lg font-bold">{t(`features.${k}.title`)}</h3>
                <p className="mt-1.5 text-pretty text-muted">{t(`features.${k}.body`)}</p>
              </article>
            ))}
          </div>
        </Section>

        {/* How it works */}
        <Section id="how" className="bg-soft">
          <SectionHead title={t("steps.title")} lead={t("steps.lead")} />
          <ol className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((k, i) => (
              <li key={k} className="card relative">
                <span className="mb-3 grid size-10 place-items-center rounded-full bg-brand text-lg font-extrabold text-brand-ink">
                  {i + 1}
                </span>
                <h3 className="text-lg font-bold">{t(`steps.${k}.title`)}</h3>
                <p className="mt-1.5 text-pretty text-muted">{t(`steps.${k}.body`)}</p>
              </li>
            ))}
          </ol>
          <div className="mt-8 text-center">
            <Link href="/signup" className="btn min-h-12 rounded-[14px] px-6">
              {t("steps.cta")} →
            </Link>
          </div>
        </Section>

        {/* Pricing */}
        <Section id="pricing">
          <SectionHead title={t("pricing.title")} lead={t("pricing.lead", { days: TRIAL_DAYS })} />
          <div className="mx-auto grid max-w-4xl gap-5 md:grid-cols-2">
            <div className="card flex flex-col p-7">
              <h3 className="text-xl font-bold">{t("pricing.freeName")}</h3>
              <p className="mt-1 text-sm text-muted">{t("pricing.freeSub")}</p>
              <p className="my-5 text-5xl font-extrabold">{t("pricing.freePrice")}</p>
              <ul className="grid gap-2.5">
                {FREE_LIST.map((k) => (
                  <li key={k} className="flex gap-2">
                    <Check />
                    {t(`pricing.freeList.${k}`, limits)}
                  </li>
                ))}
              </ul>
              <div className="grow" />
              <Link href="/signup" className="btn btn-sec mt-7 min-h-12 w-full rounded-[14px]">
                {t("pricing.freeCta")}
              </Link>
            </div>

            <div className="card relative flex flex-col border-2 border-brand p-7 shadow-lg">
              <span className="absolute -top-3 right-6 rounded-full bg-brand px-3 py-1 text-xs font-bold text-brand-ink">
                {t("pricing.proBadge")}
              </span>
              <h3 className="text-xl font-bold">{t("pricing.proName")}</h3>
              <p className="mt-1 text-sm text-muted">{t("pricing.proSub")}</p>
              <p className="mt-5 text-5xl font-extrabold">
                {price(ALL_IN_PRO.monthly.MYR, "MYR")}
                <span className="text-lg font-bold text-muted">{t("pricing.perMonth")}</span>
              </p>
              <p className="mt-1 mb-5 text-sm text-muted">
                {t("pricing.proYear", {
                  year: price(ALL_IN_PRO.yearly.MYR, "MYR"),
                  usd: price(ALL_IN_PRO.monthly.USD, "USD"),
                })}
              </p>
              <ul className="grid gap-2.5">
                {ALL_IN_PRO.includes.map((id) => (
                  <li key={id} className="flex gap-2">
                    <Check />
                    {tAddons(id)}
                  </li>
                ))}
              </ul>
              <div className="grow" />
              <Link href="/signup" className="btn mt-7 min-h-12 w-full rounded-[14px]">
                {t("pricing.proCta", { days: TRIAL_DAYS })}
              </Link>
            </div>
          </div>

          <div className="mx-auto mt-10 max-w-4xl">
            <h3 className="mb-3 text-center font-bold">{t("pricing.addonsTitle")}</h3>
            <ul className="overflow-hidden rounded-[14px] border border-line bg-card">
              {(Object.keys(ADDONS) as AddonId[]).map((id) => (
                <li key={id} className="flex items-center justify-between gap-4 border-b border-line px-5 py-3 last:border-b-0">
                  <span>{tAddons(id)}</span>
                  <span className="shrink-0 font-bold">
                    {t("pricing.addonPrice", { price: price(ADDONS[id].monthly.MYR, "MYR") })}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-center text-sm text-pretty text-muted">{t("pricing.note")}</p>
          </div>
        </Section>

        {/* FAQ */}
        <Section id="faq" className="bg-soft">
          <SectionHead title={t("faq.title")} />
          <div className="mx-auto grid max-w-3xl gap-3">
            {FAQ.map((n) => (
              <details key={n} className="card group p-0">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 p-5 font-bold [&::-webkit-details-marker]:hidden">
                  {t(`faq.q${n}`)}
                  <span className="text-xl text-muted transition-transform group-open:rotate-45" aria-hidden="true">
                    +
                  </span>
                </summary>
                <p className="px-5 pb-5 text-pretty text-muted">{t(`faq.a${n}`, limits)}</p>
              </details>
            ))}
          </div>
        </Section>

        {/* Final call to action */}
        <Section>
          <div className="rounded-[28px] bg-brand px-6 py-12 text-center text-brand-ink">
            <h2 className="text-[clamp(26px,4vw,38px)] leading-tight font-extrabold text-balance">{t("final.title")}</h2>
            <p className="mt-3 text-lg opacity-90">{t("final.body")}</p>
            <Link
              href="/signup"
              className="mt-7 inline-flex min-h-14 items-center rounded-[14px] bg-white px-7 text-lg font-bold text-[#1f1a17]"
            >
              {t("final.cta")}
            </Link>
          </div>
        </Section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-[1180px] flex-col gap-4 px-[max(5vw,16px)] py-8 text-sm text-muted md:flex-row md:items-center">
          <div className="grow">
            <b className="text-ink">AOMI Eats</b> · {t("footer.tagline")}
          </div>
          <nav className="flex flex-wrap gap-4 font-bold">
            <Link href="/help" className="hover:text-ink">
              {t("footer.help")}
            </Link>
            <Link href="/login" className="hover:text-ink">
              {t("footer.signIn")}
            </Link>
            <Link href="/signup" className="hover:text-ink">
              {t("footer.signUp")}
            </Link>
          </nav>
          <div>{t("footer.rights", { year: new Date().getFullYear() })}</div>
        </div>
      </footer>
    </>
  );
}
