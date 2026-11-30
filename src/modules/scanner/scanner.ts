/**
 * Scanner phones (shared, browser-safe). The cafe's phone scans a customer's
 * member card or voucher QR and sends it to the payment screen on the cashier.
 */
import { MEMBER_QR_PREFIX, VOUCHER_QR_PREFIX } from "@/modules/members/codes";

/** Same rule as the database: member card (+phone) or voucher code. */
export const SCAN_CODE_RE = /^AOMI-[MV]:[A-Za-z0-9+]{4,20}$/;

export type ScanKind = "member" | "voucher";

/** What a scanned QR is, or null if it isn't one of ours. */
export function scanKind(code: string): ScanKind | null {
  const c = code.trim();
  if (!SCAN_CODE_RE.test(c)) return null;
  return c.startsWith(MEMBER_QR_PREFIX) ? "member" : c.startsWith(VOUCHER_QR_PREFIX) ? "voucher" : null;
}

/** How often the open payment screen asks for a waiting scan (ms). */
export const SCAN_POLL_MS = 2000;

export const scannerPath = (token: string) => `/s/${token}`;
