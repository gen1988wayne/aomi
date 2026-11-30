"use server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { scanKind } from "@/modules/scanner/scanner";

export type SubmitScanResult = { ok: true; scanId: string } | { ok: false; error: "notMember" | "unpaired" | "off" | "rate" | "failed" };

const TOKEN = z.string().regex(/^[A-Za-z0-9_-]{16,40}$/);

/** The cafe phone sends a scanned member card / voucher to the cashier's payment screen. */
export async function submitScan(token: string, code: string): Promise<SubmitScanResult> {
  if (!TOKEN.safeParse(token).success) return { ok: false, error: "unpaired" };
  const c = String(code ?? "").trim();
  if (!scanKind(c)) return { ok: false, error: "notMember" };
  const db = createAdminClient();
  if (!db) return { ok: false, error: "failed" };
  const { data, error } = await db.rpc("submit_scan", { p_token: token, p_code: c });
  if (error) {
    const h = error.hint ?? "";
    return { ok: false, error: h === "unpaired" || h === "off" || h === "rate" || h === "notMember" ? h : "failed" };
  }
  return { ok: true, scanId: data as string };
}

/** Has the cashier picked the scan up yet? */
export async function scanState(token: string, scanId: string): Promise<"taken" | "waiting" | "expired"> {
  if (!TOKEN.safeParse(token).success || !z.uuid().safeParse(scanId).success) return "expired";
  const { data } = await createAdminClient()!.rpc("scan_state", { p_token: token, p_scan: scanId });
  return data === "taken" || data === "waiting" ? data : "expired";
}
