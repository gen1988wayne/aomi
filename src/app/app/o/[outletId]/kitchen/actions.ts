"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { SOUNDS } from "@/modules/kitchen/sound-ids";
import { getOutletContext } from "@/modules/tenancy/outlet";
import { can } from "@/modules/tenancy/roles";

export type ScreenResult = { ok: true } | { ok: false; error: "notAllowed" | "invalid" | "saveFailed" };

const screenSchema = z.object({
  name: z.string().trim().min(1).max(40),
  sound: z.enum(SOUNDS),
  categoryIds: z.array(z.uuid()).max(100).nullable(),
});

async function guard(outletId: string) {
  const ctx = await getOutletContext(outletId);
  if (!can(ctx.role, "outlet.settings")) return null;
  return { ctx, supabase: (await createClient())! };
}

export async function saveScreen(outletId: string, id: string | null, input: z.input<typeof screenSchema>): Promise<ScreenResult> {
  const g = await guard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  const p = screenSchema.safeParse(input);
  if (!p.success) return { ok: false, error: "invalid" };
  const row = { name: p.data.name, sound: p.data.sound, category_ids: p.data.categoryIds?.length ? p.data.categoryIds : null };
  const { error } = id
    ? await g.supabase.from("kitchen_screens").update(row).eq("id", id).eq("outlet_id", outletId)
    : await g.supabase.from("kitchen_screens").insert({ ...row, business_id: g.ctx.business.id, outlet_id: outletId });
  if (error) return { ok: false, error: "saveFailed" };
  revalidatePath(`/app/o/${outletId}/kitchen`);
  return { ok: true };
}

export async function deleteScreen(outletId: string, id: string): Promise<ScreenResult> {
  const g = await guard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "saveFailed" };
  const { error } = await g.supabase.from("kitchen_screens").delete().eq("id", id).eq("outlet_id", outletId);
  if (error) return { ok: false, error: "saveFailed" };
  revalidatePath(`/app/o/${outletId}/kitchen`);
  return { ok: true };
}

// ------------------------------------------------------------------ queue displays (counter TV)
const queueSchema = z.object({ name: z.string().trim().min(1).max(40), show: z.enum(["all", "counter"]) });

export async function addQueueDisplay(outletId: string, input: z.input<typeof queueSchema>): Promise<ScreenResult> {
  const g = await guard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  const p = queueSchema.safeParse(input);
  if (!p.success) return { ok: false, error: "invalid" };
  const { error } = await g.supabase.from("queue_displays").insert({ business_id: g.ctx.business.id, outlet_id: outletId, name: p.data.name, show: p.data.show });
  if (error) return { ok: false, error: "saveFailed" };
  revalidatePath(`/app/o/${outletId}/kitchen`);
  return { ok: true };
}

export async function setQueueShow(outletId: string, id: string, show: "all" | "counter"): Promise<ScreenResult> {
  const g = await guard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  if (!z.uuid().safeParse(id).success || (show !== "all" && show !== "counter")) return { ok: false, error: "invalid" };
  const { error } = await g.supabase.from("queue_displays").update({ show }).eq("id", id).eq("outlet_id", outletId);
  if (error) return { ok: false, error: "saveFailed" };
  revalidatePath(`/app/o/${outletId}/kitchen`);
  return { ok: true };
}

export async function removeQueueDisplay(outletId: string, id: string): Promise<ScreenResult> {
  const g = await guard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "invalid" };
  const { error } = await g.supabase.from("queue_displays").delete().eq("id", id).eq("outlet_id", outletId);
  if (error) return { ok: false, error: "saveFailed" };
  revalidatePath(`/app/o/${outletId}/kitchen`);
  return { ok: true };
}

// ------------------------------------------------------------------ self-order kiosks
export async function addKiosk(outletId: string, name: string): Promise<ScreenResult> {
  const g = await guard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  const n = z.string().trim().min(1).max(40).safeParse(name);
  if (!n.success) return { ok: false, error: "invalid" };
  const { error } = await g.supabase.from("kiosks").insert({ business_id: g.ctx.business.id, outlet_id: outletId, name: n.data });
  if (error) return { ok: false, error: "saveFailed" };
  revalidatePath(`/app/o/${outletId}/kitchen`);
  return { ok: true };
}

/** Remove a kiosk: its link stops working at once. */
export async function removeKiosk(outletId: string, id: string): Promise<ScreenResult> {
  const g = await guard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "invalid" };
  const { error } = await g.supabase.from("kiosks").delete().eq("id", id).eq("outlet_id", outletId);
  if (error) return { ok: false, error: "saveFailed" };
  revalidatePath(`/app/o/${outletId}/kitchen`);
  return { ok: true };
}
