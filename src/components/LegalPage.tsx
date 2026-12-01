import type { ReactNode } from "react";
import { getLocale, getTranslations } from "next-intl/server";
import { TopBar } from "@/components/TopBar";
import { SiteFooter } from "@/components/SiteFooter";
import { LEGAL } from "@/config/legal";
import { PRO_TRIAL_DAYS, TRIAL_DAYS } from "@/config/pricing";

type Section = { h: string; p: string[] };
export type LegalDoc = "privacy" | "terms";

/** Replaces {company}, {email}, … in policy text; a missing company detail shows a highlighted placeholder. */
function fill(text: string, missing: string): ReactNode[] {
  const values: Record<string, string> = {
    company: LEGAL.company,
    regNo: LEGAL.regNo,
    email: LEGAL.email,
    address: LEGAL.address,
    proDays: String(PRO_TRIAL_DAYS),
    days: String(TRIAL_DAYS),
  };
  return text.split(/(\{[a-zA-Z]+\})/g).map((part, i) => {
    const key = /^\{([a-zA-Z]+)\}$/.exec(part)?.[1];
    if (!key || !(key in values)) return part;
    const v = values[key];
    if (!v) {
      return (
        <mark key={i} className="rounded bg-[color-mix(in_srgb,var(--warn)_25%,transparent)] px-1 text-ink">
          {missing}
        </mark>
      );
    }
    if (key === "email") {
      return (
        <a key={i} href={`mailto:${v}`} className="font-semibold text-brand underline underline-offset-2">
          {v}
        </a>
      );
    }
    return <span key={i}>{v}</span>;
  });
}

/** Privacy Policy or Terms of Service, from messages/<locale>.json → legal.<doc>. */
export async function LegalPage({ doc }: { doc: LegalDoc }) {
  const [t, locale] = await Promise.all([getTranslations("legal"), getLocale()]);
  const sections = t.raw(`${doc}.sections`) as Section[];
  const missing = t("missing");
  const date = new Intl.DateTimeFormat(locale === "zh" ? "zh-CN" : locale === "ms" ? "ms-MY" : "en-MY", { dateStyle: "long", timeZone: "Asia/Kuala_Lumpur" }).format(
    new Date(`${LEGAL.updated}T00:00:00+08:00`),
  );
  const other: LegalDoc = doc === "privacy" ? "terms" : "privacy";
  return (
    <>
      <TopBar />
      <main className="mx-auto w-full max-w-[760px] px-[max(5vw,16px)] py-[clamp(32px,6vw,72px)]">
        <h1 className="text-[clamp(30px,5vw,44px)] leading-tight font-extrabold text-balance">{t(`${doc}.title`)}</h1>
        <p className="mt-2 text-sm text-muted">{t("updated", { date })}</p>
        <p className="mt-6 text-lg text-pretty">{fill(t.raw(`${doc}.intro`) as string, missing)}</p>

        <nav aria-label={t("onThisPage")} className="card mt-8">
          <h2 className="mb-2 text-sm font-bold text-muted">{t("onThisPage")}</h2>
          <ol className="grid list-decimal gap-1 pl-5">
            {sections.map((s, i) => (
              <li key={i}>
                <a href={`#s${i + 1}`} className="font-semibold hover:text-brand">
                  {s.h}
                </a>
              </li>
            ))}
          </ol>
        </nav>

        {sections.map((s, i) => (
          <section key={i} id={`s${i + 1}`} className="mt-10 scroll-mt-20">
            <h2 className="text-xl font-extrabold">
              {i + 1}. {s.h}
            </h2>
            <ul className="mt-3 grid list-disc gap-2 pl-5 text-pretty marker:text-muted">
              {s.p.map((p, j) => (
                <li key={j}>{fill(p, missing)}</li>
              ))}
            </ul>
          </section>
        ))}

        <p className="mt-12 border-t border-line pt-6 text-sm text-muted">
          <a href={`/${other}`} className="font-bold text-brand">
            {t(other === "privacy" ? "privacyLink" : "termsLink")} →
          </a>
        </p>
      </main>
      <SiteFooter />
    </>
  );
}
