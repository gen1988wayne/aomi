import type { Metadata, Viewport } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getLocale } from "next-intl/server";
import { Plus_Jakarta_Sans } from "next/font/google";
import { ServiceWorker } from "@/components/ServiceWorker";
import { SITE_URL } from "@/lib/site";
import "./globals.css";

// Self-hosted at build time, so it still works offline. Chinese uses system fonts
// (Noto Sans SC / PingFang) to keep the app light.
const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--font-jakarta", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "AOMI Eats",
  description: "Free POS and QR table ordering for cafes and restaurants. 0% commission.",
  openGraph: { siteName: "AOMI Eats", type: "website" },
  // Search Console / Bing Webmaster Tools: paste each tool's verification code
  // into these Vercel environment variables (or verify by DNS instead).
  verification: {
    google: process.env.GOOGLE_SITE_VERIFICATION || undefined,
    other: process.env.BING_SITE_VERIFICATION ? { "msvalidate.01": process.env.BING_SITE_VERIFICATION } : undefined,
  },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = { themeColor: "#e2582b" };

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const locale = await getLocale();
  return (
    <html lang={locale} className={`${jakarta.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <NextIntlClientProvider>{children}</NextIntlClientProvider>
        <ServiceWorker />
      </body>
    </html>
  );
}
