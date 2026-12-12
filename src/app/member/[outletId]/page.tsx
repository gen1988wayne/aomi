import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { NextIntlClientProvider } from "next-intl";
import QRCode from "qrcode";
import { customerLocale } from "@/modules/features/features";
import { LOCALE_COOKIE } from "@/modules/i18n/config";
import { withFallback } from "@/modules/i18n/messages";
import { guessLocale } from "@/modules/i18n/request";
import { memberCookieName, readMemberSession } from "@/modules/members/auth";
import { loadMemberAccount, loadMemberOutlet, MEMBER_QR_PREFIX, VOUCHER_QR_PREFIX } from "@/modules/members/data";
import { MemberPortal } from "./MemberPortal";
import { loadPickupConfig, pickupOpen } from "@/modules/pickup/data";
import { outletHas } from "@/modules/plans/server";

export const metadata: Metadata = { robots: { index: false } };

const qr = (text: string) => QRCode.toString(text, { type: "svg", margin: 1, errorCorrectionLevel: "M" });

export default async function MemberPage({
  params,
  searchParams,
}: {
  params: Promise<{ outletId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { outletId } = await params;
  const sp = await searchParams;
  const t = sp.t;
  const backToken = typeof t === "string" && /^[A-Za-z0-9_-]{16,40}$/.test(t) ? t : null;
  const outlet = await loadMemberOutlet(outletId);
  if (!outlet || !outlet.features.members) notFound();
  const jar = await cookies();
  const memberId = readMemberSession(jar.get(memberCookieName(outlet.businessId))?.value, outlet.businessId);
  const account = memberId ? await loadMemberAccount(memberId, outlet.businessId) : null;
  const codes = account
    ? {
        member: await qr(MEMBER_QR_PREFIX + account.phone),
        vouchers: Object.fromEntries(await Promise.all(account.vouchers.map(async (v) => [v.code, await qr(VOUCHER_QR_PREFIX + v.code)] as const))),
      }
    : null;
  const pickupHref = pickupOpen(await loadPickupConfig(outlet.outletId)) && (await outletHas(outlet.outletId, "takeaway")) ? `/p/${outlet.outletId}` : null;
  const locale = customerLocale(outlet.languages, jar.get(LOCALE_COOKIE)?.value, await guessLocale(outlet.languages.locales));
  const messages = await withFallback(locale);
  return (
    <NextIntlClientProvider locale={locale} messages={messages}>
      <MemberPortal outlet={outlet} account={account} codes={codes} pickupHref={pickupHref} backHref={backToken ? `/t/${backToken}` : sp.p === "1" ? `/p/${outlet.outletId}` : null} />
    </NextIntlClientProvider>
  );
}
