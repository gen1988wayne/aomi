"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { siteOrigin } from "@/lib/site";
import { cleanTableLabel, nextTableLabel, tableLink } from "@/modules/tables/tables";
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

// ------------------------------------------------------------ timed table QR
export type PassResult = { ok: true; link: string; expiresAt: string | null } | { ok: false; error: "notAllowed" | "invalid" | "saveFailed" };

/**
 * QR for printing: a timed one (1–48 hours, optionally ending once the bill is
 * paid; ends the table's earlier timed QR), or `hours = 0` for the table's
 * permanent QR.
 */
export async function tableQrForPrint(outletId: string, tableId: string, hours: number, untilPaid: boolean): Promise<PassResult> {
  const ctx = await getOutletContext(outletId);
  if (!can(ctx.role, "orders.take")) return { ok: false, error: "notAllowed" };
  if (!/^[0-9a-f-]{36}$/i.test(tableId) || !Number.isInteger(hours) || hours < 0 || hours > 48) return { ok: false, error: "invalid" };
  const db = (await createClient())!;
  const origin = await siteOrigin();
  if (hours === 0) {
    const { data } = await db.from("dining_tables").select("qr_token").eq("id", tableId).eq("outlet_id", outletId).maybeSingle();
    return data ? { ok: true, link: tableLink(origin, data.qr_token), expiresAt: null } : { ok: false, error: "invalid" };
  }
  const { data, error } = await db.rpc("create_table_pass", { p_table: tableId, p_hours: hours, p_until_paid: untilPaid });
  const row = ((data ?? []) as { token: string; expires_at: string }[])[0];
  if (error || !row) return { ok: false, error: "saveFailed" };
  revalidatePath(`/app/o/${outletId}/tables`);
  return { ok: true, link: tableLink(origin, row.token), expiresAt: row.expires_at };
}

/** "End now": the table's timed QR stops taking orders. */
export async function endTableQr(outletId: string, tableId: string): Promise<TableResult> {
  const ctx = await getOutletContext(outletId);
  if (!can(ctx.role, "orders.take")) return { ok: false, error: "notAllowed" };
  const { error } = await (await createClient())!.rpc("end_table_passes", { p_table: tableId });
  if (error) return { ok: false, error: "saveFailed" };
  revalidatePath(`/app/o/${outletId}/tables`);
  return { ok: true };
}

/** Permanent table QR codes on/off (off = only freshly printed timed QR codes take orders). */
export async function setPermanentQr(outletId: string, on: boolean): Promise<TableResult> {
  const g = await guard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  const { data: cur } = await g.supabase.from("outlets").select("features").eq("id", outletId).single();
  const base = cur?.features && typeof cur.features === "object" && !Array.isArray(cur.features) ? (cur.features as Record<string, unknown>) : {};
  const { error } = await g.supabase.from("outlets").update({ features: { ...base, permanentQr: !!on } }).eq("id", outletId);
  if (error) return { ok: false, error: "saveFailed" };
  revalidatePath(`/app/o/${outletId}/tables`);
  return { ok: true };
}
