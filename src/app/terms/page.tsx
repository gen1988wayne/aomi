import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { LegalPage } from "@/components/LegalPage";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("legal.terms");
  return { title: `${t("title")} · AOMI Eats`, alternates: { canonical: "/terms" } };
}

export default function TermsPage() {
  return <LegalPage doc="terms" />;
}
