import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { AomiWordmark } from "./AomiLogo";
import { LOCALES, LOCALE_LABELS } from "@/modules/i18n/config";
import { localizedPath } from "@/modules/i18n/site-urls";

/** Footer of the public website (landing page, Privacy Policy, Terms). */
export async function SiteFooter() {
  const [t, tl, tc] = await Promise.all([getTranslations("landing.footer"), getTranslations("legal"), getTranslations("common")]);
  const links: [string, string][] = [
    ["/help", t("help")],
    ["/login?next=/app", t("signIn")],
    ["/login?next=/portal", t("portal")],
    ["/signup", t("signUp")],
    ["/privacy", tl("privacyLink")],
    ["/terms", tl("termsLink")],
  ];
  return (
    <footer className="border-t border-line">
      <div className="mx-auto flex max-w-[1180px] flex-col gap-4 px-[max(5vw,16px)] py-8 text-sm text-muted md:flex-row md:items-center">
        <div className="grow">
          <AomiWordmark product="Eats" className="mb-1 text-base text-ink" />
          <p>{t("tagline")}</p>
        </div>
        <nav className="flex flex-wrap gap-x-4 gap-y-2 font-bold">
          {links.map(([href, label]) => (
            <Link key={href} href={href} className="hover:text-ink">
              {label}
            </Link>
          ))}
        </nav>
        <div className="flex flex-col gap-1 md:items-end">
          <nav aria-label={tc("language")} className="flex gap-3 font-bold">
            {LOCALES.map((l) => (
              <a key={l} href={localizedPath("/", l)} hrefLang={l === "zh" ? "zh-Hans" : l} className="hover:text-ink">
                {LOCALE_LABELS[l]}
              </a>
            ))}
          </nav>
          <div>{t("rights", { year: new Date().getFullYear() })}</div>
        </div>
      </div>
    </footer>
  );
}
