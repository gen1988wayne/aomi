import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { hhmm, localClock, menuNow, activePromotions, type Hours, type Promotion, type TimedItem, type TimedResult } from "./schedule";

export type Timing = { categories: ({ id: string } & Hours)[]; promotions: Promotion[]; timezone: string };

/** Category hours and promotions for an outlet (any client that can read them). */
export async function loadTiming(db: SupabaseClient, outletId: string): Promise<Timing> {
  const [cats, promos, outlet] = await Promise.all([
    db.from("menu_categories").select("id, available_days, available_from, available_to").eq("outlet_id", outletId),
    db.from("promotions").select("id, name, name_ms, name_zh, name_th, name_id, name_vi, percent_off_bp, category_ids, days, start_time, end_time, active").eq("outlet_id", outletId).eq("active", true),
    db.from("outlets").select("timezone").eq("id", outletId).maybeSingle(),
  ]);
  return {
    timezone: (outlet.data?.timezone as string) || "Asia/Kuala_Lumpur",
    categories: (cats.data ?? []).map((c) => ({ id: c.id, days: c.available_days, from: hhmm(c.available_from), to: hhmm(c.available_to) })),
    promotions: (promos.data ?? []).map((p) => ({
      id: p.id,
      name: p.name,
      name_ms: p.name_ms,
      name_zh: p.name_zh,
      name_th: p.name_th,
      name_id: p.name_id,
      name_vi: p.name_vi,
      percentBp: p.percent_off_bp,
      categoryIds: p.category_ids,
      days: p.days,
      from: hhmm(p.start_time)!,
      to: hhmm(p.end_time)!,
      active: p.active,
    })),
  };
}

/** Prices and availability right now for these items. */
export function priceNow(items: readonly TimedItem[], timing: Timing, now = new Date()): Map<string, TimedResult> {
  return menuNow(items, timing.categories, timing.promotions, localClock(now, timing.timezone));
}

/** Promotions running right now (for banners). */
export function promotionsNow(timing: Timing, now = new Date()): Promotion[] {
  return activePromotions(timing.promotions, localClock(now, timing.timezone));
}
