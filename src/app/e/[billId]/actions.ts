"use server";
import { createAdminClient } from "@/lib/supabase/admin";
import { cleanBuyer, type BuyerKey, type FieldError } from "@/modules/einvoice";
import { loadInvoiceReceipt } from "@/modules/einvoice/data";

export type RequestResult =
  | { ok: true }
  | { ok: false; error: "fields"; fields: Partial<Record<BuyerKey, FieldError>> }
  | { ok: false; error: "off" | "closed" | "voided" | "exists" | "tooMany" | "failed" };

/** Save a customer's tax invoice request for a receipt (checked here and again in the database). */
export async function requestInvoice(billId: string, raw: Record<string, unknown>): Promise<RequestResult> {
  const receipt = await loadInvoiceReceipt(billId);
  const db = createAdminClient();
  if (!receipt || !db) return { ok: false, error: "off" };
  if (receipt.voided) return { ok: false, error: "voided" };
  if (receipt.request) return { ok: false, error: "exists" };
  if (!receipt.open) return { ok: false, error: "closed" };
  const p = cleanBuyer(receipt.outlet.country, raw && typeof raw === "object" ? raw : {});
  if (!p.ok) return { ok: false, error: "fields", fields: p.errors };
  const { error } = await db.rpc("request_invoice", { p_bill: billId, p_buyer: p.buyer });
  if (!error) return { ok: true };
  const hint = error.hint;
  if (hint === "closed" || hint === "voided" || hint === "exists" || hint === "off") return { ok: false, error: hint };
  return { ok: false, error: hint === "rate" ? "tooMany" : "failed" };
}
