import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { hhmm, localClock } from "@/modules/menu/schedule";
import { NAME_LOCALES, type NameLocale } from "@/modules/i18n/config";
import { emptyTexts, localDate, runningPopups, type Texts, type Popup, type PopupAction, type PopupFrequency, type PopupPlace, type PublicPopup } from "./popups";

export const POPUP_COLUMNS =
  "id, title, title_ms, title_zh, title_th, title_id, title_vi, body, body_ms, body_zh, body_th, body_id, body_vi, button_text, button_text_ms, button_text_zh, button_text_th, button_text_id, button_text_vi, image_path, action, item_id, category_id, link_url, places, frequency, starts_on, ends_on, days, start_time, end_time, active, sort, updated_at";

type Row = {
  id: string; title: string; body: string; button_text: string; image_path: string | null; action: string;
  item_id: string | null; category_id: string | null; link_url: string | null; places: string[]; frequency: string;
  starts_on: string | null; ends_on: string | null; days: number[]; start_time: string | null; end_time: string | null;
  active: boolean; sort: number; updated_at: string;
} & Record<`${"title" | "body" | "button_text"}_${NameLocale}`, string | null | undefined>;

/** title / title_ms / … columns → { en, ms, … } (missing → ""). */
const texts = (r: Row, col: "title" | "body" | "button_text"): Texts =>
  ({ en: r[col], ...Object.fromEntries(NAME_LOCALES.map((l) => [l, r[`${col}_${l}`] ?? ""])) }) as Texts;

/** { en, ms, … } → title / title_ms / … columns. */
export function textColumns(col: "title" | "body" | "button_text", t: Texts): Record<string, string> {
  return { [col]: t.en, ...Object.fromEntries(NAME_LOCALES.map((l) => [`${col}_${l}`, t[l] ?? ""])) };
}

export function rowToPopup(r: Row): Popup {
  return {
    id: r.id,
    title: texts(r, "title"),
    body: texts(r, "body"),
    button: texts(r, "button_text"),
    imagePath: r.image_path,
    action: r.action as PopupAction,
    itemId: r.item_id,
    categoryId: r.category_id,
    linkUrl: r.link_url,
    places: r.places as PopupPlace[],
    frequency: r.frequency as PopupFrequency,
    startsOn: r.starts_on,
    endsOn: r.ends_on,
    days: r.days,
    from: hhmm(r.start_time),
    to: hhmm(r.end_time),
    active: r.active,
    sort: r.sort,
    updatedAt: r.updated_at,
  };
}

/** All of an outlet's pop-ups (owner screen). */
export async function loadPopups(db: SupabaseClient, outletId: string): Promise<Popup[]> {
  const { data } = await db.from("popups").select(POPUP_COLUMNS).eq("outlet_id", outletId).order("sort").order("created_at");
  return ((data ?? []) as Row[]).map(rowToPopup);
}

export type CustomerPopups = { today: string; list: (PublicPopup & { places: PopupPlace[] })[] };

/**
 * Pop-ups running now (outlet's local date and time) for the customer pages.
 * Buttons that point at an item or category no longer on the menu just close.
 */
export async function customerPopups(db: SupabaseClient, outletId: string, timezone: string, onMenu: { items: Set<string>; categories: Set<string> }, now = new Date()): Promise<CustomerPopups> {
  const today = localDate(now, timezone);
  const { data } = await db.from("popups").select(POPUP_COLUMNS).eq("outlet_id", outletId).eq("active", true);
  const all = ((data ?? []) as Row[]).map(rowToPopup);
  const clock = localClock(now, timezone);
  const running = new Map<string, Popup>();
  for (const place of ["table", "pickup", "kiosk"] as const) for (const p of runningPopups(all, place, today, clock)) running.set(p.id, p);
  const list = [...running.values()]
    .sort((a, b) => a.sort - b.sort)
    .map((p) => {
      const dead = (p.action === "item" && !(p.itemId && onMenu.items.has(p.itemId))) || (p.action === "category" && !(p.categoryId && onMenu.categories.has(p.categoryId)));
      return {
        id: p.id,
        title: p.title,
        body: p.body,
        button: dead ? emptyTexts() : p.button,
        imagePath: p.imagePath,
        action: dead ? ("close" as const) : p.action,
        itemId: dead ? null : p.itemId,
        categoryId: dead ? null : p.categoryId,
        linkUrl: p.linkUrl,
        frequency: p.frequency,
        updatedAt: p.updatedAt,
        places: p.places,
      };
    });
  return { today, list };
}
