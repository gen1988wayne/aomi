/**
 * Where each screen lives. The café screen (/app/o/…) is for daily work on the
 * counter tablet; the owner's Backend Portal (/portal/o/…) holds the settings
 * that change how the business runs.
 */
export const PORTAL_SECTIONS = ["business", "taxes", "payments", "einvoice", "features", "staff", "loyalty", "feedback", "pickup", "scanner", "branding", "popups", "plan"] as const;
export const CAFE_SECTIONS = ["printer", "display"] as const;
export type PortalSection = (typeof PORTAL_SECTIONS)[number];
export type CafeSection = (typeof CAFE_SECTIONS)[number];

export const isPortalSection = (s: string): s is PortalSection => (PORTAL_SECTIONS as readonly string[]).includes(s);

/** Link to a settings section, in the café screen or the portal. */
export function settingsHref(outletId: string, section: string): string {
  return isPortalSection(section) ? `/portal/o/${outletId}/settings?s=${section}` : `/app/o/${outletId}/settings?s=${section}`;
}

/** Link to a screen given as a café tab ("menu") or "settings?s=<section>". */
export function screenHref(outletId: string, screen: string): string {
  const m = /^settings\?s=([a-z]+)$/.exec(screen);
  return m ? settingsHref(outletId, m[1]) : `/app/o/${outletId}/${screen}`;
}
