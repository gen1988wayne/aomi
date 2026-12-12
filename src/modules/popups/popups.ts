/**
 * Pop-ups (browser-safe, shared by AOMI products): a picture + short text the
 * customer sees when they open the QR menu, self-pickup page or kiosk.
 * Which pop-ups run now is decided on the server (outlet time zone); how often
 * one customer sees it is remembered on their phone.
 */
import { inWindow, type Clock } from "@/modules/menu/schedule";
import { LOCALES, type Locale } from "@/modules/i18n/config";

export const POPUP_PLACES = ["table", "pickup", "kiosk"] as const;
export type PopupPlace = (typeof POPUP_PLACES)[number];
export const POPUP_ACTIONS = ["close", "item", "category", "link"] as const;
export type PopupAction = (typeof POPUP_ACTIONS)[number];
export const POPUP_FREQUENCIES = ["visit", "day", "once"] as const;
export type PopupFrequency = (typeof POPUP_FREQUENCIES)[number];

export type Texts = Record<Locale, string>;
export const emptyTexts = (): Texts => Object.fromEntries(LOCALES.map((l) => [l, ""])) as Texts;

/** What the owner edits. */
export type PopupDraft = {
  title: Texts;
  body: Texts;
  button: Texts;
  imagePath: string | null;
  action: PopupAction;
  itemId: string | null;
  categoryId: string | null;
  linkUrl: string | null;
  places: PopupPlace[];
  frequency: PopupFrequency;
  startsOn: string | null;
  endsOn: string | null;
  days: number[];
  from: string | null;
  to: string | null;
};

export type Popup = PopupDraft & { id: string; active: boolean; sort: number; updatedAt: string };

/** What the customer's phone gets: only what it shows. */
export type PublicPopup = Pick<Popup, "id" | "title" | "body" | "button" | "imagePath" | "action" | "itemId" | "categoryId" | "linkUrl" | "frequency" | "updatedAt">;

export const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

export const EMPTY_DRAFT: PopupDraft = {
  title: emptyTexts(),
  body: emptyTexts(),
  button: emptyTexts(),
  imagePath: null,
  action: "close",
  itemId: null,
  categoryId: null,
  linkUrl: null,
  places: [...POPUP_PLACES],
  frequency: "day",
  startsOn: null,
  endsOn: null,
  days: ALL_DAYS,
  from: null,
  to: null,
};

/** "YYYY-MM-DD" in a time zone. */
export function localDate(now: Date, tz: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Is this pop-up running at this place right now? */
export function isRunning(p: Pick<Popup, "active" | "places" | "startsOn" | "endsOn" | "days" | "from" | "to">, place: PopupPlace, today: string, clock: Clock): boolean {
  if (!p.active || !p.places.includes(place)) return false;
  if (p.startsOn && today < p.startsOn) return false;
  if (p.endsOn && today > p.endsOn) return false;
  return inWindow(p.days, p.from, p.to, clock);
}

/** Pop-ups to show at a place now, in the owner's order. */
export function runningPopups<T extends Popup>(popups: readonly T[], place: PopupPlace, today: string, clock: Clock): T[] {
  return popups.filter((p) => isRunning(p, place, today, clock)).sort((a, b) => a.sort - b.sort);
}

/** Remembered on the phone: pop-up id + version → the day it was last shown. */
export type SeenLog = Record<string, string>;
export const seenKey = (p: Pick<PublicPopup, "id" | "updatedAt">) => `${p.id}@${p.updatedAt}`;

/** Should this customer see it (again)? Editing a pop-up shows it again. */
export function shouldShow(p: Pick<PublicPopup, "id" | "updatedAt" | "frequency">, seen: SeenLog, today: string, shownThisVisit: boolean): boolean {
  if (shownThisVisit) return false;
  const last = seen[seenKey(p)];
  if (p.frequency === "visit") return true;
  if (p.frequency === "day") return last !== today;
  return !last;
}

/** Text in the customer's language, falling back to English. */
export function pick(t: Texts, locale: string): string {
  // Indonesian readers get the Malay text when there's no Indonesian one.
  const order = locale === "id" ? [t.id, t.ms] : [(t as Record<string, string | undefined>)[locale]];
  return order.map((v) => (v ?? "").trim()).find(Boolean) || t.en;
}

/** Ready-made starts for the owner (texts come from translation files). */
export const POPUP_TEMPLATES = [
  { id: "newItem", icon: "✨", action: "item", frequency: "day" },
  { id: "happyHour", icon: "🍹", action: "category", frequency: "day" },
  { id: "closed", icon: "📅", action: "close", frequency: "visit" },
  { id: "festive", icon: "🏮", action: "close", frequency: "once" },
  { id: "follow", icon: "📸", action: "link", frequency: "once" },
] as const satisfies readonly { id: string; icon: string; action: PopupAction; frequency: PopupFrequency }[];
export type PopupTemplateId = (typeof POPUP_TEMPLATES)[number]["id"];
