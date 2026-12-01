import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { RECEIPT_BUCKET } from "./data";

/**
 * Days a payment screenshot is kept after its pickup is finished (accepted,
 * rejected or cancelled). Owner's decision, 1 Dec 2026: 30 days (PDPA: keep
 * customers' payment details no longer than needed to settle disputes).
 */
export const RECEIPT_KEEP_DAYS = 30;
const BATCH = 100;
const MAX_BATCHES = 20;

/** Deletes old payment screenshots (files first, then their paths). Returns how many were deleted. */
export async function deleteOldPickupReceipts(): Promise<number> {
  const db = createAdminClient();
  if (!db) return 0;
  let deleted = 0;
  for (let i = 0; i < MAX_BATCHES; i++) {
    const { data, error } = await db.rpc("expired_pickup_receipts", { p_days: RECEIPT_KEEP_DAYS, p_limit: BATCH });
    if (error) throw new Error(`expired_pickup_receipts: ${error.message}`);
    const rows = (data ?? []) as { id: string; receipt_path: string }[];
    if (!rows.length) break;
    const removed = await db.storage.from(RECEIPT_BUCKET).remove(rows.map((r) => r.receipt_path));
    if (removed.error) throw new Error(`remove receipts: ${removed.error.message}`);
    const { data: n, error: forgetError } = await db.rpc("forget_pickup_receipts", {
      p_ids: rows.map((r) => r.id),
      p_paths: rows.map((r) => r.receipt_path),
    });
    if (forgetError) throw new Error(`forget_pickup_receipts: ${forgetError.message}`);
    deleted += Number(n) || 0;
    if (rows.length < BATCH) break;
  }
  return deleted;
}
