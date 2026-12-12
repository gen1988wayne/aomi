"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { portalFor } from "@/modules/accounts/portal-access";
import { cleanSeller, invoiceCountry, readSeller, type FieldError, type InvoiceRequestRow, type Seller } from "@/modules/einvoice";
import { loadInvoiceMonth } from "@/modules/einvoice/data";
import type { ReportBill } from "@/modules/reports/reports";
import { getOutletContext } from "@/modules/tenancy/outlet";
import { can } from "@/modules/tenancy/roles";

export type EinvoiceResult = { ok: true } | { ok: false; error: "notAllowed" | "notOffered" | "invalid" | "failed"; fields?: Partial<Record<keyof Seller, FieldError>> };

/** Backend Portal only (owner's or manager's ID + PIN). */
async function guard(outletId: string) {
  const ctx = await getOutletContext(outletId);
  if (!can(ctx.role, "outlet.settings")) return null;
  const portal = await portalFor(ctx.business.id);
  if (!portal) return null;
  return { ctx, portal, db: (await createClient())! };
}

/** Switch requests on/off and save the café's own tax details (needed to switch on). */
export async function saveEinvoice(outletId: string, input: { on: boolean; seller: Record<string, unknown> }): Promise<EinvoiceResult> {
  const g = await guard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  const country = invoiceCountry(g.ctx.outlet.currency);
  if (!country) return { ok: false, error: "notOffered" };
  const raw = input.seller && typeof input.seller === "object" ? input.seller : {};
  const p = cleanSeller(country, raw);
  if (!p.ok && input.on) return { ok: false, error: "invalid", fields: p.errors };
  const seller = p.ok ? p.seller : readSeller(raw);
  const { error } = await g.db.from("outlets").update({ einvoice_on: !!input.on, einvoice_seller: seller }).eq("id", outletId);
  if (error) return { ok: false, error: "failed" };
  revalidatePath(`/app/o/${outletId}`, "layout");
  revalidatePath(`/portal/o/${outletId}`, "layout");
  return { ok: true };
}

/** A month's requests and receipts (for the list and the downloads). */
export async function getEinvoiceMonth(outletId: string, month: string): Promise<{ requests: InvoiceRequestRow[]; bills: ReportBill[] } | null> {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return null;
  const g = await guard(outletId);
  if (!g) return null;
  return loadInvoiceMonth(g.db, outletId, g.ctx.outlet.timezone, month);
}

const issuedSchema = z.object({ id: z.uuid(), issued: z.boolean(), ref: z.string().trim().max(100) });

/** Mark a request issued (with the MyInvois UUID or invoice number) or back to new. */
export async function markInvoiceIssued(outletId: string, input: z.input<typeof issuedSchema>): Promise<EinvoiceResult> {
  const g = await guard(outletId);
  if (!g) return { ok: false, error: "notAllowed" };
  const p = issuedSchema.safeParse(input);
  if (!p.success) return { ok: false, error: "invalid" };
  const { error } = await g.db
    .from("invoice_requests")
    .update(p.data.issued ? { status: "issued", issued_ref: p.data.ref, issued_at: new Date().toISOString(), issued_by: g.ctx.userId } : { status: "new", issued_ref: "", issued_at: null, issued_by: null })
    .eq("id", p.data.id)
    .eq("outlet_id", outletId);
  return error ? { ok: false, error: "failed" } : { ok: true };
}
