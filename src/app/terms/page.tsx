import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { isLocale } from "@/modules/i18n/config";
import { languageAlternates } from "@/modules/i18n/site-urls";
import { LegalPage } from "@/components/LegalPage";

export async function generateMetadata(): Promise<Metadata> {
  const [t, locale] = await Promise.all([getTranslations("legal.terms"), getLocale()]);
  return { title: `${t("title")} · AOMI Eats`, alternates: languageAlternates("/terms", isLocale(locale) ? locale : "en") };
}

export default function TermsPage() {
  return <LegalPage doc="terms" />;
}
