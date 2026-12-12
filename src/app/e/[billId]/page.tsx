import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { NextIntlClientProvider } from "next-intl";
import { customerLocale } from "@/modules/features/features";
import { LOCALE_COOKIE } from "@/modules/i18n/config";
import { withFallback } from "@/modules/i18n/messages";
import { guessLocale } from "@/modules/i18n/request";
import { loadInvoiceReceipt } from "@/modules/einvoice/data";
import { InvoiceRequestForm } from "./InvoiceRequestForm";

export const metadata: Metadata = { robots: { index: false } };

/** "Get a tax invoice for this receipt": the QR on a paid receipt opens this page. */
export default async function InvoiceRequestPage({ params }: { params: Promise<{ billId: string }> }) {
  const { billId } = await params;
  const receipt = await loadInvoiceReceipt(billId);
  if (!receipt) notFound();
  const locale = customerLocale(receipt.outlet.languages, (await cookies()).get(LOCALE_COOKIE)?.value, await guessLocale(receipt.outlet.languages.locales));
  const messages = await withFallback(locale);
  return (
    <NextIntlClientProvider locale={locale} messages={messages}>
      <InvoiceRequestForm receipt={receipt} />
    </NextIntlClientProvider>
  );
}
