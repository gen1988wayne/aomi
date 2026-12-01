"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { cleanTableLabel, nextTableLabel } from "@/modules/tables/tables";
import { getOutletContext } from "@/modules/tenancy/outlet";
import { can } from "@/modules/tenancy/roles";

export type TableResult = { ok: true } | { ok: false; error: "notAllowed" | "limit" | "duplicate" | "invalid" | "saveFailed" };

async function guard(outletId: string) {
  const ctx = await getOutletContext(outletId);
  if (!can(ctx.role, "outlet.settings")) return null;
  return { ctx, supabase: (await createClient())! };
}

const fail = (code?: string): TableResult => ({
  ok: false,
  error: code === "P0001" ? "limit" : code === "23505" ? "duplicate" : "saveFailed",
});

export async function addTable(outletId: string): Promise<TableResult> {
  const g = await guard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  const { data: rows } = await g.supabase.from("dining_tables").select("label, sort").eq("outlet_id", outletId);
  const label = nextTableLabel((rows ?? []).map((r) => r.label));
  const sort = Math.max(0, ...(rows ?? []).map((r) => r.sort)) + 1;
  const { error } = await g.supabase
    .from("dining_tables")
    .insert({ business_id: g.ctx.business.id, outlet_id: outletId, label, sort });
  if (error) return fail(error.code);
  revalidatePath(`/app/o/${outletId}/tables`);
  return { ok: true };
}

export async function renameTable(outletId: string, tableId: string, raw: string): Promise<TableResult> {
  const g = await guard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  if (!z.uuid().safeParse(tableId).success) return { ok: false, error: "invalid" };
  const label = cleanTableLabel(raw);
  if (!label) return { ok: false, error: "invalid" };
  const { error } = await g.supabase.from("dining_tables").update({ label }).eq("id", tableId).eq("outlet_id", outletId);
  if (error) return fail(error.code);
  revalidatePath(`/app/o/${outletId}/tables`);
  return { ok: true };
}

export async function deleteTable(outletId: string, tableId: string): Promise<TableResult> {
  const g = await guard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  if (!z.uuid().safeParse(tableId).success) return { ok: false, error: "invalid" };
  const { error } = await g.supabase.from("dining_tables").delete().eq("id", tableId).eq("outlet_id", outletId);
  if (error) return fail(error.code);
  revalidatePath(`/app/o/${outletId}/tables`);
  return { ok: true };
}

export async function resetTableQr(outletId: string, tableId: string): Promise<TableResult> {
  const g = await guard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  if (!z.uuid().safeParse(tableId).success) return { ok: false, error: "invalid" };
  const { error } = await g.supabase.rpc("reset_table_qr", { p_table: tableId });
  if (error) return fail(error.code);
  revalidatePath(`/app/o/${outletId}/tables`);
  return { ok: true };
}
