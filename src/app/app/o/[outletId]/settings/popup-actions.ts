"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { portalFor } from "@/modules/accounts/portal-access";
import { isMediaPathFor, MEDIA_BUCKET } from "@/modules/media/media";
import { DEMO_POPUP_IMAGE } from "@/modules/demo/menu";
import { LOCALES, type Locale } from "@/modules/i18n/config";
import { textColumns } from "@/modules/popups/data";
import { POPUP_ACTIONS, POPUP_FREQUENCIES, POPUP_PLACES, type PopupDraft, type Texts } from "@/modules/popups/popups";
import { getOutletContext } from "@/modules/tenancy/outlet";
import { can } from "@/modules/tenancy/roles";

export type PopupResult = { ok: true; id?: string } | { ok: false; error: "notAllowed" | "invalid" | "plan" | "link" | "failed" };

/** Pop-ups are portal settings: owner or manager with the Backend Portal open. */
async function guard(outletId: string) {
  const ctx = await getOutletContext(outletId);
  if (!can(ctx.role, "outlet.settings")) return null;
  if (!(await portalFor(ctx.business.id))) return null;
  return { ctx, db: (await createClient())! };
}

function done(outletId: string, id?: string): PopupResult {
  revalidatePath(`/portal/o/${outletId}`, "layout");
  return { ok: true, id };
}

const text = (max: number) =>
  z.object(Object.fromEntries(LOCALES.map((l) => [l, l === "en" ? z.string().trim().max(max) : z.string().trim().max(max).default("")])) as Record<Locale, z.ZodDefault<z.ZodString>>);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable();

const draftSchema = z
  .object({
    title: text(60).refine((t) => t.en.length > 0),
    body: text(300),
    button: text(30),
    imagePath: z.string().max(200).nullable(),
    action: z.enum(POPUP_ACTIONS),
    itemId: z.uuid().nullable(),
    categoryId: z.uuid().nullable(),
    linkUrl: z.string().trim().max(300).nullable(),
    places: z.array(z.enum(POPUP_PLACES)).min(1).max(3),
    frequency: z.enum(POPUP_FREQUENCIES),
    startsOn: date,
    endsOn: date,
    days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
    from: time,
    to: time,
  })
  .refine((d) => (d.from === null) === (d.to === null) && (d.from === null || d.from !== d.to))
  .refine((d) => !d.startsOn || !d.endsOn || d.endsOn >= d.startsOn)
  .refine((d) => d.action !== "item" || d.itemId)
  .refine((d) => d.action !== "category" || d.categoryId);

/** "instagram.com/heiya" → "https://instagram.com/heiya"; anything else that isn't https → null. */
function cleanLink(v: string | null): string | null {
  const s = (v ?? "").trim();
  if (!s) return null;
  const withScheme = /^https?:\/\//i.test(s) ? s.replace(/^http:/i, "https:") : `https://${s}`;
  try {
    const u = new URL(withScheme);
    return u.protocol === "https:" && u.hostname.includes(".") && !/\s/.test(withScheme) ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Create (id null) or edit a pop-up. active: switched on after saving. */
export async function savePopup(outletId: string, id: string | null, input: PopupDraft, active: boolean): Promise<PopupResult> {
  const g = await guard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  const p = draftSchema.safeParse(input);
  if (!p.success || (id !== null && !z.uuid().safeParse(id).success) || typeof active !== "boolean") return { ok: false, error: "invalid" };
  const d = p.data;
  const link = d.action === "link" ? cleanLink(d.linkUrl) : null;
  if (d.action === "link" && !link) return { ok: false, error: "link" };
  const demoImage = g.ctx.business.isDemo && d.imagePath === DEMO_POPUP_IMAGE;
  if (d.imagePath && !demoImage && !isMediaPathFor(d.imagePath, g.ctx.business.id, outletId)) return { ok: false, error: "invalid" };
  // The button's item / category must be on this outlet's menu.
  if (d.action === "item") {
    const { data } = await g.db.from("menu_items").select("id").eq("id", d.itemId!).eq("outlet_id", outletId).maybeSingle();
    if (!data) return { ok: false, error: "invalid" };
  }
  if (d.action === "category") {
    const { data } = await g.db.from("menu_categories").select("id").eq("id", d.categoryId!).eq("outlet_id", outletId).maybeSingle();
    if (!data) return { ok: false, error: "invalid" };
  }
  const row = {
    ...textColumns("title", d.title as Texts),
    ...textColumns("body", d.body as Texts),
    ...textColumns("button_text", d.button as Texts),
    image_path: d.imagePath,
    action: d.action,
    item_id: d.action === "item" ? d.itemId : null,
    category_id: d.action === "category" ? d.categoryId : null,
    link_url: link,
    places: d.places,
    frequency: d.frequency,
    starts_on: d.startsOn,
    ends_on: d.endsOn,
    days: [...new Set(d.days)].sort(),
    start_time: d.from,
    end_time: d.to,
    active,
  };
  let oldImage: string | null = null;
  if (id) {
    const { data: cur } = await g.db.from("popups").select("image_path").eq("id", id).eq("outlet_id", outletId).maybeSingle();
    if (!cur) return { ok: false, error: "invalid" };
    oldImage = cur.image_path;
    const { error } = await g.db.from("popups").update(row).eq("id", id).eq("outlet_id", outletId);
    if (error) return { ok: false, error: error.message.includes("popup_limit") ? "plan" : "failed" };
  } else {
    const { data: last } = await g.db.from("popups").select("sort").eq("outlet_id", outletId).order("sort", { ascending: false }).limit(1).maybeSingle();
    const { data, error } = await g.db
      .from("popups")
      .insert({ ...row, business_id: g.ctx.business.id, outlet_id: outletId, sort: (last?.sort ?? -1) + 1 })
      .select("id")
      .single();
    if (error) return { ok: false, error: error.message.includes("popup_limit") ? "plan" : "failed" };
    id = data.id as string;
  }
  if (oldImage && oldImage !== d.imagePath && !oldImage.startsWith("/")) await g.db.storage.from(MEDIA_BUCKET).remove([oldImage]);
  return done(outletId, id ?? undefined);
}

/** The on/off switch. */
export async function setPopupActive(outletId: string, id: string, active: boolean): Promise<PopupResult> {
  const g = await guard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  if (!z.uuid().safeParse(id).success || typeof active !== "boolean") return { ok: false, error: "invalid" };
  const { error } = await g.db.from("popups").update({ active }).eq("id", id).eq("outlet_id", outletId);
  if (error) return { ok: false, error: error.message.includes("popup_limit") ? "plan" : "failed" };
  return done(outletId);
}

/** Move up (-1) or down (+1): when two run at once, the higher one shows first. */
export async function movePopup(outletId: string, id: string, dir: -1 | 1): Promise<PopupResult> {
  const g = await guard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  if (!z.uuid().safeParse(id).success || (dir !== -1 && dir !== 1)) return { ok: false, error: "invalid" };
  const { data } = await g.db.from("popups").select("id, sort").eq("outlet_id", outletId).order("sort").order("created_at");
  const list = data ?? [];
  const i = list.findIndex((r) => r.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return { ok: true };
  [list[i], list[j]] = [list[j], list[i]];
  for (const [n, r] of list.entries()) if (r.sort !== n) await g.db.from("popups").update({ sort: n }).eq("id", r.id).eq("outlet_id", outletId);
  return done(outletId);
}

export async function deletePopup(outletId: string, id: string): Promise<PopupResult> {
  const g = await guard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "invalid" };
  const { data: cur } = await g.db.from("popups").select("image_path").eq("id", id).eq("outlet_id", outletId).maybeSingle();
  const { error } = await g.db.from("popups").delete().eq("id", id).eq("outlet_id", outletId);
  if (error) return { ok: false, error: "failed" };
  if (cur?.image_path && !cur.image_path.startsWith("/")) await g.db.storage.from(MEDIA_BUCKET).remove([cur.image_path]);
  return done(outletId);
}
