import type { Locale } from "@/modules/i18n/config";
/**
 * How-to videos for the Help Centre, filmed during the pilot.
 * Add a YouTube video ID (the part after "v=" in the link) for a topic, per
 * language; English is used when a language has no video yet.
 * e.g. "payment": { en: "dQw4w9WgXcQ", ms: "...", zh: "..." }
 */
export const HELP_VIDEOS: Record<string, Partial<Record<Locale, string>>> = {};

export function helpVideo(topic: string, locale: string): string | null {
  const v = HELP_VIDEOS[topic];
  if (!v) return null;
  const id = v[locale as "en"] ?? v.en ?? null;
  return id && /^[A-Za-z0-9_-]{6,20}$/.test(id) ? id : null;
}
