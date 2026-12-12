import { cookies, headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { detectLocale, isLocale, LOCALE_COOKIE, DEFAULT_LOCALE, type Locale } from "./config";
import { withFallback } from "./messages";
import { LOCALE_HEADER } from "./site-urls";

/** The visitor's country from Vercel's edge (empty when running locally). */
export async function visitorCountry(): Promise<string | null> {
  return (await headers()).get("x-vercel-ip-country");
}

/** First-visit guess from the browser language and country, limited to `allowed`. */
export async function guessLocale(allowed?: readonly Locale[]): Promise<Locale | null> {
  const h = await headers();
  return detectLocale(h.get("accept-language"), h.get("x-vercel-ip-country"), allowed);
}

export default getRequestConfig(async () => {
  const h = await headers();
  // A language address (/ms, /zh/privacy …) wins: set by the proxy on the rewrite.
  const fromPath = h.get(LOCALE_HEADER);
  const fromCookie = (await cookies()).get(LOCALE_COOKIE)?.value;
  const locale = isLocale(fromPath) ? fromPath : isLocale(fromCookie) ? fromCookie : ((await guessLocale()) ?? DEFAULT_LOCALE);
  return {
    locale,
    messages: await withFallback(locale),
    timeZone: "Asia/Kuala_Lumpur",
  };
});
