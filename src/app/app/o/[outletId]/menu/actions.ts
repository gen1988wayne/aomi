"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getOutletContext } from "@/modules/tenancy/outlet";
import { can, type Permission } from "@/modules/tenancy/roles";
import { isMediaPathFor, MEDIA_BUCKET } from "@/modules/media/media";
import { menuItemInputSchema, sampleMenu, type BulkItem, type MenuItemInput } from "@/modules/menu";

export type ActionResult = { ok: true; count?: number } | { ok: false; error: string };

async function guard(outletId: string, permission: Permission) {
  const ctx = await getOutletContext(outletId);
  if (!can(ctx.role, permission)) return null;
  return { ctx, supabase: (await createClient())! };
}

const done = (outletId: string, extra?: Partial<{ count: number }>): ActionResult => {
  revalidatePath(`/app/o/${outletId}/menu`);
  revalidatePath(`/portal/o/${outletId}/menu`);
  return { ok: true, ...extra };
};

export async function saveItem(outletId: string, itemId: string | null, input: MenuItemInput): Promise<ActionResult> {
  const g = await guard(outletId, "menu.edit");
  if (!g) return { ok: false, error: "notAllowed" };
  const parsed = menuItemInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" };
  const d = parsed.data;
  if (d.photoPath && !isMediaPathFor(d.photoPath, g.ctx.business.id, outletId)) return { ok: false, error: "invalid" };
  let oldPhoto: string | null = null;
  if (itemId) {
    const { data: cur } = await g.supabase.from("menu_items").select("photo_path").eq("id", itemId).maybeSingle();
    oldPhoto = cur?.photo_path ?? null;
  }
  const row = {
    business_id: g.ctx.business.id,
    outlet_id: outletId,
    category_id: d.categoryId,
    name: d.name,
    name_ms: d.name_ms,
    name_zh: d.name_zh,
    name_th: d.name_th,
    name_id: d.name_id,
    name_vi: d.name_vi,
    description: d.description,
    price: d.price,
    sold_out: d.soldOut,
    option_groups: d.optionGroups,
    photo_path: d.photoPath,
  };
  if (itemId) {
    const { error } = await g.supabase.from("menu_items").update(row).eq("id", itemId).eq("outlet_id", outletId);
    if (error) return { ok: false, error: "saveFailed" };
  } else {
    const { data: last } = await g.supabase
      .from("menu_items")
      .select("sort")
      .eq("outlet_id", outletId)
      .order("sort", { ascending: false })
      .limit(1)
      .maybeSingle();
    const { error } = await g.supabase.from("menu_items").insert({ ...row, sort: (last?.sort ?? 0) + 1 });
    if (error) return { ok: false, error: "saveFailed" };
  }
  if (oldPhoto && oldPhoto !== d.photoPath) await g.supabase.storage.from(MEDIA_BUCKET).remove([oldPhoto]); // best effort
  return done(outletId);
}

export async function deleteItem(outletId: string, itemId: string): Promise<ActionResult> {
  const g = await guard(outletId, "menu.edit");
  if (!g) return { ok: false, error: "notAllowed" };
  if (!z.uuid().safeParse(itemId).success) return { ok: false, error: "saveFailed" };
  const { data: gone, error } = await g.supabase.from("menu_items").delete().eq("id", itemId).eq("outlet_id", outletId).select("photo_path");
  if (error) return { ok: false, error: "saveFailed" };
  // Only remove the photo of an item that was really deleted here.
  const photo = gone?.[0]?.photo_path;
  if (photo) await g.supabase.storage.from(MEDIA_BUCKET).remove([photo]); // best effort
  return done(outletId);
}

export async function setSoldOut(outletId: string, itemId: string, soldOut: boolean): Promise<ActionResult> {
  const g = await guard(outletId, "orders.take");
  if (!g) return { ok: false, error: "notAllowed" };
  if (!z.uuid().safeParse(itemId).success || typeof soldOut !== "boolean") return { ok: false, error: "saveFailed" };
  const { error } = await g.supabase.rpc("set_sold_out", { p_item: itemId, p_sold_out: soldOut });
  return error ? { ok: false, error: "saveFailed" } : done(outletId);
}

const categoriesSchema = z
  .array(
    z.object({
      id: z.uuid().nullable(),
      name: z.string().trim().min(1).max(60),
      name_ms: z.string().trim().max(60).default(""),
      name_zh: z.string().trim().max(60).default(""),
      name_th: z.string().trim().max(60).default(""),
      name_id: z.string().trim().max(60).default(""),
      name_vi: z.string().trim().max(60).default(""),
    }),
  )
  .max(100)
  .refine((cs) => new Set(cs.map((c) => c.name.toLowerCase())).size === cs.length, "duplicateCategory");

/** Replace the category list: keeps order, renames, adds, and deletes the ones left out. */
export async function saveCategories(
  outletId: string,
  categories: { id: string | null; name: string; name_ms: string; name_zh: string; name_th: string; name_id: string; name_vi: string }[],
): Promise<ActionResult> {
  const g = await guard(outletId, "menu.edit");
  if (!g) return { ok: false, error: "notAllowed" };
  const parsed = categoriesSchema.safeParse(categories);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0].message === "duplicateCategory" ? "duplicateCategory" : "invalid" };
  }
  const { data: existing, error: e1 } = await g.supabase.from("menu_categories").select("id").eq("outlet_id", outletId);
  if (e1) return { ok: false, error: "saveFailed" };
  const keep = new Set(parsed.data.flatMap((c) => (c.id ? [c.id] : [])));
  const remove = existing.map((c) => c.id).filter((id) => !keep.has(id));
  if (remove.length) {
    const { error } = await g.supabase.from("menu_categories").delete().in("id", remove);
    if (error) return { ok: false, error: "saveFailed" };
  }
  // Two passes so renames that swap names don't hit the unique (outlet, name) constraint.
  const tmp = parsed.data.filter((c) => c.id);
  for (const c of tmp) {
    const { error } = await g.supabase.from("menu_categories").update({ name: `~${c.id}` }).eq("id", c.id!);
    if (error) return { ok: false, error: "saveFailed" };
  }
  for (const [i, c] of parsed.data.entries()) {
    const row = { name: c.name, name_ms: c.name_ms, name_zh: c.name_zh, name_th: c.name_th, name_id: c.name_id, name_vi: c.name_vi, sort: i + 1 };
    const { error } = c.id
      ? await g.supabase.from("menu_categories").update(row).eq("id", c.id)
      : await g.supabase.from("menu_categories").insert({ ...row, business_id: g.ctx.business.id, outlet_id: outletId });
    if (error) return { ok: false, error: "saveFailed" };
  }
  return done(outletId);
}

const bulkItemSchema = menuItemInputSchema
  .omit({ categoryId: true, photoPath: true })
  .extend({ category: z.string().trim().min(1).max(60) });

/** Import validated rows (bulk upload or sample menu) in one transaction. */
export async function importItems(outletId: string, items: BulkItem[]): Promise<ActionResult> {
  const g = await guard(outletId, "menu.edit");
  if (!g) return { ok: false, error: "notAllowed" };
  const parsed = z.array(bulkItemSchema).min(1).max(1000).safeParse(items);
  if (!parsed.success) return { ok: false, error: "invalid" };
  const { data, error } = await g.supabase.rpc("import_menu_items", { p_outlet: outletId, p_items: parsed.data });
  if (error) return { ok: false, error: "saveFailed" };
  return done(outletId, { count: data as number });
}

export async function loadSampleMenu(outletId: string): Promise<ActionResult> {
  return importItems(outletId, sampleMenu((await getOutletContext(outletId)).outlet.currency));
}

// ------------------------------------------------------------------ menu hours & promotions
const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/;
const daysSchema = z.array(z.number().int().min(0).max(6)).min(1).max(7);
const hoursSchema = z
  .object({ days: daysSchema.nullable(), from: z.string().regex(timeRe).nullable(), to: z.string().regex(timeRe).nullable() })
  .refine((h) => (h.from === null) === (h.to === null) && (h.from === null || h.from !== h.to));

/** A category's menu hours (null days/times = all day, every day). */
export async function saveCategoryHours(outletId: string, categoryId: string, input: z.input<typeof hoursSchema>): Promise<ActionResult> {
  const g = await guard(outletId, "menu.edit");
  if (!g) return { ok: false, error: "notAllowed" };
  const p = hoursSchema.safeParse(input);
  if (!z.uuid().safeParse(categoryId).success || !p.success) return { ok: false, error: "invalid" };
  const days = p.data.days && p.data.days.length < 7 ? [...new Set(p.data.days)].sort() : null;
  const { error } = await g.supabase
    .from("menu_categories")
    .update({ available_days: days, available_from: p.data.from, available_to: p.data.to })
    .eq("id", categoryId)
    .eq("outlet_id", outletId);
  return error ? { ok: false, error: "saveFailed" } : done(outletId);
}

const promoSchema = z.object({
  name: z.string().trim().min(1).max(40),
  percent: z.number().min(1).max(90),
  categoryIds: z.array(z.uuid()).max(100),
  days: daysSchema,
  from: z.string().regex(timeRe),
  to: z.string().regex(timeRe),
  active: z.boolean(),
}).refine((x) => x.from !== x.to);

/** Add or change a promotion (e.g. Happy hour: drinks 20% off, weekdays 15:00–17:00). */
export async function savePromotion(outletId: string, id: string | null, input: z.input<typeof promoSchema>): Promise<ActionResult> {
  const g = await guard(outletId, "menu.edit");
  if (!g) return { ok: false, error: "notAllowed" };
  const p = promoSchema.safeParse(input);
  if (!p.success || (id !== null && !z.uuid().safeParse(id).success)) return { ok: false, error: "invalid" };
  const row = {
    name: p.data.name,
    percent_off_bp: Math.round(p.data.percent * 100),
    category_ids: p.data.categoryIds.length ? p.data.categoryIds : null,
    days: [...new Set(p.data.days)].sort(),
    start_time: p.data.from,
    end_time: p.data.to,
    active: p.data.active,
  };
  const { error } = id
    ? await g.supabase.from("promotions").update(row).eq("id", id).eq("outlet_id", outletId)
    : await g.supabase.from("promotions").insert({ ...row, business_id: g.ctx.business.id, outlet_id: outletId });
  return error ? { ok: false, error: "saveFailed" } : done(outletId);
}

export async function deletePromotion(outletId: string, id: string): Promise<ActionResult> {
  const g = await guard(outletId, "menu.edit");
  if (!g) return { ok: false, error: "notAllowed" };
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "invalid" };
  const { error } = await g.supabase.from("promotions").delete().eq("id", id).eq("outlet_id", outletId);
  return error ? { ok: false, error: "saveFailed" } : done(outletId);
}
