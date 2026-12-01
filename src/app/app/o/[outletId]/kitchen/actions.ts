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
