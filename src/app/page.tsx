import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { getLocale, getTranslations } from "next-intl/server";
import { isLocale } from "@/modules/i18n/config";
import { HREFLANG, languageAlternates, localizedPath, OG_LOCALE } from "@/modules/i18n/site-urls";
import { StructuredData } from "@/components/landing/StructuredData";
import { TopBar } from "@/components/TopBar";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteAnalytics } from "@/components/SiteAnalytics";
import { getPlans } from "@/modules/plans/server";
import { AI_DAILY_LIMIT } from "@/config/ai";
import {
  CashierScene,
  CoinsScene,
  GiftScene,
  KitchenScene,
  MenuScene,
  PairScene,
  PrintQrScene,
  ScanScene,
  SignupScene,
  TimerScene,
} from "@/components/landing/Illustrations";
import { Pricing } from "@/components/landing/Pricing";
import { Savings } from "@/components/landing/Savings";
import { formatMoney, type CurrencyCode, type Minor } from "@/modules/money";

/** Marketing price: "RM 59" rather than "RM 59.00"; keeps sen when there are any. */
function price(amount: Minor | undefined, currency: CurrencyCode): string {
  return formatMoney(amount ?? 0, currency).replace(/\.00$/, "");
}

export async function generateMetadata(): Promise<Metadata> {
  const [t, locale] = await Promise.all([getTranslations("landing.meta"), getLocale()]);
  const title = t("title");
  const description = t("description", { tables: (await getPlans()).limits.freeTables });
  const lang = isLocale(locale) ? locale : "en";
  const alternates = languageAlternates("/", lang);
  return {
    title,
    description,
    alternates,
    openGraph: { title, description, url: alternates.canonical, siteName: "AOMI Eats", type: "website", locale: OG_LOCALE[lang] },
    twitter: { card: "summary_large_image", title, description },
  };
}

/** Feature cards, grouped: take orders, run the counter and kitchen, bring customers back. */
const FEATURE_GROUPS = [
  ["order", ["qr", "kiosk", "pickup"]],
  ["run", ["pos", "kitchen", "queue", "print", "staff", "offline"]],
  ["grow", ["members", "popups", "menu", "reports", "brand", "langs"]],
] as const;
type FeatureKey = (typeof FEATURE_GROUPS)[number][1][number];
const STEPS = [
  ["s1", SignupScene],
  ["s2", MenuScene],
  ["s3", PrintQrScene],
  ["s4", PairScene],
] as const;
const WHY = [
  ["qr", ScanScene],
  ["commission", CoinsScene],
  ["free", GiftScene],
  ["fast", TimerScene],
] as const;
const FLOW = [
  ["s1", ScanScene],
  ["s2", KitchenScene],
  ["s3", CashierScene],
] as const;
const FAQ = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

/** Simple line icons (24px, stroke = currentColor). */
const ICONS: Record<FeatureKey, ReactNode> = {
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
  kiosk: (
    <>
      <rect x="5" y="2" width="14" height="14" rx="2" />
      <path d="M12 16v4M8 22h8M9 7h6M9 11h4" />
    </>
  ),
  queue: (
    <>
      <rect x="2" y="4" width="20" height="13" rx="2" />
      <path d="M8 21h8M12 17v4M7 10.5h3M14 9v3" />
    </>
  ),
  pickup: (
    <>
      <path d="M6 7h12l-1 14H7z" />
      <path d="M9 7a3 3 0 0 1 6 0" />
    </>
  ),
  members: (
    <>
      <path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" />
    </>
  ),
  popups: (
    <>
      <path d="M3 11v2a1 1 0 0 0 1 1h3l5 4V6L7 10H4a1 1 0 0 0-1 1Z" />
      <path d="M16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12" />
    </>
  ),
  langs: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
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

/** CSS-only preview of an AOMI AI chat: an action to confirm, then a question in another language. */
async function AiChatPreview() {
  const t = await getTranslations("landing.ai");
  const bubbleMe = "ml-auto max-w-[80%] rounded-2xl rounded-br-md bg-brand px-4 py-2.5 text-sm font-semibold text-brand-ink";
  const bubbleAi = "max-w-[85%] rounded-2xl rounded-bl-md border border-line bg-bg px-4 py-2.5 text-sm";
  return (
    <div aria-hidden="true" className="mx-auto w-full max-w-[440px] select-none rounded-[24px] border border-line bg-card p-4 shadow-xl">
      <div className="mb-4 flex items-center gap-2 border-b border-line pb-3">
        <span className="grid size-8 place-items-center rounded-full bg-brand text-sm font-extrabold text-brand-ink">AI</span>
        <b>AOMI AI</b>
      </div>
      <div className="grid gap-3">
        <p className={bubbleMe}>{t("q1")}</p>
        <div className={bubbleAi}>
          <p>{t("a1")}</p>
          <div className="mt-3 flex gap-2">
            <span className="rounded-lg bg-brand px-3 py-1.5 text-xs font-bold text-brand-ink">{t("yes")}</span>
            <span className="rounded-lg border border-line px-3 py-1.5 text-xs font-bold">{t("no")}</span>
          </div>
        </div>
        <p className={bubbleMe}>{t("q2")}</p>
        <div className={bubbleAi}>
          <p>{t("a2")}</p>
          <span className="mt-2 inline-block rounded-full bg-soft px-3 py-1 text-xs font-bold text-brand">{t("link")}</span>
        </div>
      </div>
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
  const plans = await getPlans();
  const limits = { tables: plans.limits.freeTables, days: plans.limits.freeHistoryDays, n: AI_DAILY_LIMIT };
  const locale = await getLocale();
  const lang = isLocale(locale) ? locale : "en";

  return (
    <div className="site contents">
      <StructuredData
        path={localizedPath("/", lang)}
        lang={HREFLANG[lang]}
        name={t("meta.title")}
        description={t("meta.description", limits)}
        faq={FAQ.map((n) => ({ q: t(`faq.q${n}`), a: t(`faq.a${n}`, limits) }))}
        plans={plans}
      />
      <TopBar>
        <nav className="hidden items-center gap-1 text-sm font-bold text-muted lg:flex">
          <a href="#why" className="px-2 hover:text-ink">
            {t("nav.why")}
          </a>
          <a href="#ai" className="px-2 hover:text-ink">
            {t("nav.ai")}
          </a>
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
        <Link href="/login?next=/portal" className="hidden px-2 text-sm font-bold text-muted hover:text-ink sm:inline" data-testid="landing-portal">
          🔐 {tHome("portal")}
        </Link>
        <Link href="/login?next=/app" className="btn btn-sec min-h-9 px-3 py-1.5 text-sm" data-testid="landing-login">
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
            <p className="mt-4 max-w-[52ch] text-lg text-pretty text-muted">{tHome("lead", { tables: plans.limits.freeTables })}</p>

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
              {(["free", "noCard", "noAds", "langs"] as const).map((k) => (
                <li key={k} className="flex items-center gap-1.5">
                  <Check />
                  {t(`trust.${k}`)}
                </li>
              ))}
            </ul>
          </div>
          <HeroPreview />
        </div>

        {/* No ads */}
        <div className="bg-ink text-bg">
          <div className="mx-auto flex max-w-[1180px] flex-col items-start gap-2 px-[max(5vw,16px)] py-7 md:flex-row md:items-center md:gap-8">
            <p className="shrink-0 text-[clamp(22px,3.2vw,30px)] font-extrabold">{t("ads.title")}</p>
            <p className="max-w-[70ch] text-pretty opacity-85">{t("ads.body")}</p>
          </div>
        </div>

        {/* Selling points */}
        <Section id="why" className="bg-soft">
          <SectionHead title={t("why.title")} lead={t("why.lead")} />
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {WHY.map(([k, Art]) => (
              <article key={k} className="card flex flex-col p-0 overflow-hidden">
                <div className="border-b border-line bg-bg px-6 pt-5">
                  <Art className="mx-auto max-w-[200px] sm:max-w-none" />
                </div>
                <div className="p-5">
                  <h3 className="text-xl font-extrabold">{t(`why.${k}.title`)}</h3>
                  <p className="mt-1.5 text-pretty text-muted">{t(`why.${k}.body`, limits)}</p>
                </div>
              </article>
            ))}
          </div>
        </Section>

        {/* Main selling point: the QR ordering flow */}
        <Section>
          <SectionHead title={t("flow.title")} lead={t("flow.lead")} />
          <ol className="grid gap-8 md:grid-cols-3">
            {FLOW.map(([k, Art], i) => (
              <li key={k} className="relative text-center">
                <div className="mx-auto max-w-[240px] md:max-w-[300px]">
                  <Art />
                </div>
                <span className="mx-auto mt-2 grid size-9 place-items-center rounded-full border-2 border-ink text-base font-extrabold">
                  {i + 1}
                </span>
                <h3 className="mt-3 text-lg font-bold">{t(`flow.${k}.title`)}</h3>
                <p className="mx-auto mt-1.5 max-w-[34ch] text-pretty text-muted">{t(`flow.${k}.body`)}</p>
                {i < FLOW.length - 1 && (
                  <span aria-hidden="true" className="absolute top-[30%] -right-6 hidden text-3xl font-bold text-brand md:block">
                    →
                  </span>
                )}
              </li>
            ))}
          </ol>
        </Section>

        {/* Savings calculator */}
        <Section id="savings" className="bg-soft">
          <SectionHead title={t("calc.title")} lead={t("calc.lead")} />
          <Savings />
        </Section>

        {/* AOMI AI */}
        <Section id="ai">
          <div className="grid items-center gap-10 lg:grid-cols-[1fr_1fr]">
            <div>
              <span className="inline-block rounded-full bg-brand px-3 py-1 text-sm font-bold text-brand-ink">{t("ai.badge")}</span>
              <h2 className="mt-4 text-[clamp(26px,4vw,38px)] leading-tight font-extrabold text-balance">{t("ai.title")}</h2>
              <p className="mt-3 text-lg text-pretty text-muted">{t("ai.lead")}</p>
              <ul className="mt-6 grid gap-3">
                {(["p1", "p2", "p3"] as const).map((k) => (
                  <li key={k} className="flex gap-2">
                    <Check />
                    <span className="text-pretty">{t(`ai.${k}`)}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-6 text-sm font-semibold text-muted">{t("ai.note", { n: AI_DAILY_LIMIT })}</p>
            </div>
            <AiChatPreview />
          </div>
        </Section>

        {/* Features */}
        <Section id="features" className="bg-soft">
          <SectionHead title={t("features.title")} lead={t("features.lead")} />
          <div className="grid gap-10">
            {FEATURE_GROUPS.map(([group, keys]) => (
              <div key={group}>
                <h3 className="mb-4 text-xl font-extrabold">{t(`features.groups.${group}`)}</h3>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {keys.map((k) => (
                    <article key={k} className="card">
                      <span className="mb-3 grid size-11 place-items-center rounded-xl bg-soft text-brand">
                        <Icon>{ICONS[k]}</Icon>
                      </span>
                      <h4 className="text-lg font-bold">{t(`features.${k}.title`)}</h4>
                      <p className="mt-1.5 text-pretty text-muted">{t(`features.${k}.body`)}</p>
                    </article>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Section>

        {/* How it works */}
        <Section id="how">
          <SectionHead title={t("steps.title")} lead={t("steps.lead")} />
          <ol className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            {STEPS.map(([k, Art], i) => (
              <li key={k} className="card relative flex flex-col p-0 overflow-hidden">
                <div className="border-b border-line bg-soft px-5 pt-4">
                  <Art className="mx-auto max-w-[200px] sm:max-w-none" />
                </div>
                <div className="p-5">
                  <span className="mb-2 grid size-9 place-items-center rounded-full bg-brand text-base font-extrabold text-brand-ink">
                    {i + 1}
                  </span>
                  <h3 className="text-lg font-bold">{t(`steps.${k}.title`)}</h3>
                  <p className="mt-1.5 text-pretty text-muted">{t(`steps.${k}.body`)}</p>
                </div>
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
          <SectionHead title={t("pricing.title")} lead={t("pricing.lead", { days: plans.trials.addonDays, proDays: plans.trials.proDays })} />
          <Pricing plans={plans} />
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
            <p className="mt-3 text-lg">{t("final.body")}</p>
            <Link
              href="/signup"
              className="mt-7 inline-flex min-h-14 items-center rounded-[14px] bg-white px-7 text-lg font-bold text-[#1f1a17]"
            >
              {t("final.cta")}
            </Link>
          </div>
        </Section>
      </main>

      <SiteFooter />
      <SiteAnalytics />
    </div>
  );
}
