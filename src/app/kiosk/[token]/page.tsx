import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { NextIntlClientProvider } from "next-intl";
import { customerLocale } from "@/modules/features/features";
import { LOCALE_COOKIE } from "@/modules/i18n/config";
import { loadKiosk } from "@/modules/kiosk/data";
import { KioskScreen } from "./KioskScreen";

export const metadata: Metadata = { title: "AOMI · Order here", robots: { index: false } };
export const dynamic = "force-dynamic";

/** Self-order kiosk (a counter tablet opened with its pairing link; no login). */
export default async function KioskPage({ params }: PageProps<"/kiosk/[token]">) {
  const { token } = await params;
  const kiosk = await loadKiosk(token, true);
  if (!kiosk) notFound();
  const locale = customerLocale(kiosk.menu.outlet.languages, (await cookies()).get(LOCALE_COOKIE)?.value);
  const messages = (await import(`../../../../messages/${locale}.json`)).default;
  return (
    <NextIntlClientProvider locale={locale} messages={messages}>
      <KioskScreen token={token} data={kiosk.menu} />
    </NextIntlClientProvider>
  );
}
