"use client";
import { Analytics, type BeforeSendEvent } from "@vercel/analytics/next";

/**
 * Pages that may be counted: the public website only. Table QR, pickup,
 * member and kitchen links carry private tokens and are never sent.
 */
const PUBLIC_PATH = /^\/(help(\/[a-z0-9-]+)?|privacy|terms|signup|login)?$/;

/** Drops anything that isn't a public page and strips query strings (e.g. ?next=…). */
export function keepPublicPageView(event: BeforeSendEvent): BeforeSendEvent | null {
  const url = new URL(event.url);
  if (!PUBLIC_PATH.test(url.pathname)) return null;
  url.search = "";
  url.hash = "";
  return { ...event, url: url.toString() };
}

/** Vercel Web Analytics (cookieless page-view counts) for the public website. */
export function SiteAnalytics() {
  return <Analytics beforeSend={keepPublicPageView} />;
}
