import { cookies, headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { isLocale, LOCALE_COOKIE, negotiateLocale } from "./config";
import { LOCALE_HEADER } from "./site-urls";

export default getRequestConfig(async () => {
  const h = await headers();
  // A language address (/ms, /zh/privacy …) wins: set by the proxy on the rewrite.
  const fromPath = h.get(LOCALE_HEADER);
  const fromCookie = (await cookies()).get(LOCALE_COOKIE)?.value;
  const locale = isLocale(fromPath) ? fromPath : isLocale(fromCookie) ? fromCookie : negotiateLocale(h.get("accept-language"));
  return {
    locale,
    messages: (await import(`../../../messages/${locale}.json`)).default,
    timeZone: "Asia/Kuala_Lumpur",
  };
});
