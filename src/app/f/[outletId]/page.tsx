import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { NextIntlClientProvider } from "next-intl";
import { customerLocale } from "@/modules/features/features";
import { LOCALE_COOKIE } from "@/modules/i18n/config";
import { withFallback } from "@/modules/i18n/messages";
import { guessLocale } from "@/modules/i18n/request";
import { loadFeedbackOutlet } from "@/modules/feedback/data";
import { FeedbackForm } from "./FeedbackForm";

export const metadata: Metadata = { robots: { index: false } };

/** "How was your visit?": from the table QR page after paying, or the cafe's counter feedback link. */
export default async function FeedbackPage({ params, searchParams }: { params: Promise<{ outletId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { outletId } = await params;
  const sp = await searchParams;
  const outlet = await loadFeedbackOutlet(outletId);
  if (!outlet) notFound();
  const locale = customerLocale(outlet.languages, (await cookies()).get(LOCALE_COOKIE)?.value, await guessLocale(outlet.languages.locales));
  const messages = await withFallback(locale);
  const r = Number(sp.r);
  return (
    <NextIntlClientProvider locale={locale} messages={messages}>
      <FeedbackForm
        outlet={outlet}
        token={typeof sp.t === "string" && /^[A-Za-z0-9_-]{16,40}$/.test(sp.t) ? sp.t : null}
        initialRating={Number.isInteger(r) && r >= 1 && r <= 5 ? r : 0}
      />
    </NextIntlClientProvider>
  );
}
