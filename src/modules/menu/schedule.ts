/**
 * Menus by time of day and happy-hour prices (browser-safe, shared by AOMI
 * products). Days: 0 = Sunday … 6 = Saturday. Times "HH:MM" in the outlet's
 * time zone; an end before the start runs past midnight (22:00–02:00).
 */
import { percentOff } from "@/modules/money/promo";

export type Hours = { days: number[] | null; from: string | null; to: string | null };
export type Promotion = { id: string; name: string; name_ms: string; name_zh: string; name_th: string; name_id: string; name_vi: string; percentBp: number; categoryIds: string[] | null; days: number[]; from: string; to: string; active: boolean };
export type Clock = { day: number; minutes: number };

const DAY = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 } as Record<string, number>;

/** Weekday and minutes after midnight in a time zone. */
export function localClock(now: Date, tz: string): Clock {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now).map((x) => [x.type, x.value]),
  );
  return { day: DAY[p.weekday] ?? 0, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

const mins = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + (m || 0);
};

/** Is the clock inside these days and hours? Past-midnight windows count from the day they start. */
export function inWindow(days: readonly number[] | null, from: string | null, to: string | null, c: Clock): boolean {
  const allDays = !days || days.length === 0;
  if (!from || !to) return allDays || days!.includes(c.day);
  const f = mins(from);
  const t = mins(to);
  if (f < t) return (allDays || days!.includes(c.day)) && c.minutes >= f && c.minutes < t;
  // Overnight: evening part belongs to today, early-morning part to yesterday's window.
  if (c.minutes >= f) return allDays || days!.includes(c.day);
  if (c.minutes < t) return allDays || days!.includes((c.day + 6) % 7);
  return false;
}

/** The biggest active promotion for an item's category right now (or null). */
export function promotionFor(promos: readonly Promotion[], categoryId: string | null, c: Clock): Promotion | null {
  let best: Promotion | null = null;
  for (const p of promos) {
    if (!p.active || !inWindow(p.days, p.from, p.to, c)) continue;
    if (p.categoryIds && (!categoryId || !p.categoryIds.includes(categoryId))) continue;
    if (!best || p.percentBp > best.percentBp) best = p;
  }
  return best;
}

export type TimedItem = { id: string; categoryId: string | null; price: number };
export type TimedResult = { available: boolean; price: number; basePrice: number; promo: Promotion | null };

/** Each item's price and availability now: hidden outside its category's hours; base price discounted in a promotion. */
export function menuNow(items: readonly TimedItem[], categories: readonly ({ id: string } & Hours)[], promos: readonly Promotion[], c: Clock): Map<string, TimedResult> {
  const hours = new Map(categories.map((x) => [x.id, x]));
  const out = new Map<string, TimedResult>();
  for (const it of items) {
    const h = it.categoryId ? hours.get(it.categoryId) : undefined;
    const available = h ? inWindow(h.days, h.from, h.to, c) : true;
    const promo = promotionFor(promos, it.categoryId, c);
    out.set(it.id, { available, basePrice: it.price, price: promo ? percentOff(it.price, promo.percentBp) : it.price, promo });
  }
  return out;
}

/** Promotions running now, for the "Happy hour until 17:00" banner. */
export function activePromotions(promos: readonly Promotion[], c: Clock): Promotion[] {
  return promos.filter((p) => p.active && inWindow(p.days, p.from, p.to, c));
}

/** "15:00:00" from the database → "15:00". */
export const hhmm = (t: string | null | undefined) => (t ? t.slice(0, 5) : null);
