import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { NextIntlClientProvider } from "next-intl";
import { customerLocale } from "@/modules/features/features";
import { LOCALE_COOKIE } from "@/modules/i18n/config";
import { withFallback } from "@/modules/i18n/messages";
import { guessLocale } from "@/modules/i18n/request";
import { loadMemberAccount, loadMemberOutlet } from "@/modules/members/data";
import { loadPublicMenu } from "@/modules/ordering/public";
import { loadMemberPickups } from "@/modules/pickup/data";
import { pickupContext } from "@/modules/pickup/session";
import { PickupClosed, PickupGate, PickupMenu } from "./PickupMenu";

export const metadata: Metadata = { robots: { index: false } };

export default async function PickupPage({ params }: { params: Promise<{ outletId: string }> }) {
  const { outletId } = await params;
  const [ctx, menu] = await Promise.all([pickupContext(outletId), loadPublicMenu(outletId)]);
  if (!menu) notFound();
  const outlet = ctx?.outlet ?? (await loadMemberOutlet(outletId));
  if (!outlet) notFound();
  const locale = customerLocale(outlet.languages, (await cookies()).get(LOCALE_COOKIE)?.value, await guessLocale(outlet.languages.locales));
  const messages = await withFallback(locale);
  const account = ctx?.memberId ? await loadMemberAccount(ctx.memberId, outlet.businessId) : null;
  const pickups = account && ctx ? await loadMemberPickups(account.id, outlet.outletId) : [];
  return (
    <NextIntlClientProvider locale={locale} messages={messages}>
      {!ctx ? (
        <PickupClosed data={menu} />
      ) : !account ? (
        <PickupGate data={menu} />
      ) : (
        <PickupMenu data={menu} memberName={account.name} payQrPath={ctx.config.payQrPath!} payNote={ctx.config.payNote} initialPickups={pickups} />
      )}
    </NextIntlClientProvider>
  );
}
