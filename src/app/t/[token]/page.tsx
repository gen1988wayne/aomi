import { notFound } from "next/navigation";
import { cookies } from "next/headers";
import { NextIntlClientProvider } from "next-intl";
import { customerLocale } from "@/modules/features/features";
import { LOCALE_COOKIE } from "@/modules/i18n/config";
import { withFallback } from "@/modules/i18n/messages";
import { guessLocale } from "@/modules/i18n/request";
import type { Metadata } from "next";
import { loadPublicTable } from "@/modules/ordering/public";
import { CustomerMenu } from "./CustomerMenu";

export async function generateMetadata({ params }: PageProps<"/t/[token]">): Promise<Metadata> {
  const pub = await loadPublicTable((await params).token);
  return { title: pub ? pub.businessName : "AOMI Eats", robots: { index: false } };
}

export default async function TablePage({ params }: PageProps<"/t/[token]">) {
  const { token } = await params;
  const pub = await loadPublicTable(token);
  if (!pub) notFound();
  // Only the languages the cafe offers: the customer's own choice if allowed, else the cafe's default.
  const locale = customerLocale(pub.outlet.languages, (await cookies()).get(LOCALE_COOKIE)?.value, await guessLocale(pub.outlet.languages.locales));
  const messages = await withFallback(locale);
  return (
    <NextIntlClientProvider locale={locale} messages={messages}>
      <CustomerMenu token={token} data={pub} />
    </NextIntlClientProvider>
  );
}
