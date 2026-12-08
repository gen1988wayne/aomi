import type { ReactNode } from "react";
import { getLocale, getTranslations } from "next-intl/server";
import { TopBar } from "@/components/TopBar";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteAnalytics } from "@/components/SiteAnalytics";
import { LEGAL } from "@/config/legal";
import { PRO_TRIAL_DAYS, TRIAL_DAYS } from "@/config/pricing";
import { getPlans } from "@/modules/plans/server";

type Section = { h: string; p: string[] };
export type LegalDoc = "privacy" | "terms";

const values: Record<string, string> = {
  company: LEGAL.company || "AOMI",
  regNo: LEGAL.regNo,
  email: LEGAL.email,
  address: LEGAL.address,
  proDays: String(PRO_TRIAL_DAYS),
  days: String(TRIAL_DAYS),
};

/**
 * Drops what can't be shown yet: a line that needs the contact email is
 * hidden until LEGAL.email is set, and an empty registration number or
 * address is left out of its line (with the comma before it).
 */
function prepare(text: string): string | null {
  if (text.includes("{email}") && !values.email) return null;
  // Without a company name, '{company} ("AOMI", "we")' would read 'AOMI ("AOMI", "we")'.
  if (!LEGAL.company) text = text.replace(/\{company\}\s*[（(][^）)]*[）)]/g, "{company}");
  return text.replace(/[,，]\s*\{(regNo|address)\}/g, (m, k: string) => (values[k] ? m : ""));
}

/** Replaces {company}, {email}, … in policy text; the email becomes a link. */
function fill(text: string, vals: Record<string, string> = values): ReactNode[] {
  return text.split(/(\{[a-zA-Z]+\})/g).map((part, i) => {
    const key = /^\{([a-zA-Z]+)\}$/.exec(part)?.[1];
    if (!key || !(key in vals)) return part;
    const v = vals[key];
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
  const sections = (t.raw(`${doc}.sections`) as Section[])
    .map((s) => ({ h: s.h, p: s.p.map(prepare).filter((p): p is string => p !== null) }))
    .filter((s) => s.p.length > 0);
  const date = new Intl.DateTimeFormat(locale === "zh" ? "zh-CN" : locale === "ms" ? "ms-MY" : "en-MY", { dateStyle: "long", timeZone: "Asia/Kuala_Lumpur" }).format(
    new Date(`${LEGAL.updated}T00:00:00+08:00`),
  );
  const other: LegalDoc = doc === "privacy" ? "terms" : "privacy";
  // Trial lengths follow AOMI Admin → Plans & prices (the same for every visitor).
  const { trials } = await getPlans();
  const vals = { ...values, proDays: String(trials.proDays), days: String(trials.addonDays) };
  return (
    <div className="site contents">
      <TopBar />
      <main className="mx-auto w-full max-w-[760px] px-[max(5vw,16px)] py-[clamp(32px,6vw,72px)]">
        <h1 className="text-[clamp(30px,5vw,44px)] leading-tight font-extrabold text-balance">{t(`${doc}.title`)}</h1>
        <p className="mt-2 text-sm text-muted">{t("updated", { date })}</p>
        <p className="mt-6 text-lg text-pretty">{fill(prepare(t.raw(`${doc}.intro`) as string) ?? "", vals)}</p>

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
                <li key={j}>{fill(p, vals)}</li>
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
      <SiteAnalytics />
    </div>
  );
}
