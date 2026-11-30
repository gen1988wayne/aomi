import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import type { OrderStatus } from "@/modules/kitchen/tickets";
import type { PickupStatus, PickupTime } from "./pickup";

export const RECEIPT_BUCKET = "pickup-receipts";

export type PickupConfig = { enabled: boolean; payQrPath: string | null; payNote: string };
export const PICKUP_OFF: PickupConfig = { enabled: false, payQrPath: null, payNote: "" };

/** Pickup settings of an outlet (server: public page and settings). */
export async function loadPickupConfig(outletId: string, db: SupabaseClient | null = createAdminClient()): Promise<PickupConfig> {
  if (!db) return PICKUP_OFF;
  const { data } = await db.from("pickup_settings").select("enabled, pay_qr_path, pay_note").eq("outlet_id", outletId).maybeSingle();
  return data ? { enabled: data.enabled, payQrPath: data.pay_qr_path, payNote: data.pay_note } : PICKUP_OFF;
}

/** Usable by customers: switched on and a payment QR to show. */
export const pickupOpen = (c: PickupConfig) => c.enabled && !!c.payQrPath;

type Line = { name: string; name_ms: string; name_zh: string; qty: number; unitPrice: number; options: { choice: string }[]; note: string };
export type PickupLine = Line;

export type MemberPickup = {
  id: string;
  pickupNo: string;
  status: PickupStatus;
  /** Kitchen progress once accepted. */
  kitchen: OrderStatus | null;
  total: number;
  itemCount: number;
  pickupAt: PickupTime;
  rejectReason: string | null;
  hasReceipt: boolean;
  createdAt: string;
};

/** A member's pickups at this outlet from the last 12 hours (newest first). */
export async function loadMemberPickups(memberId: string, outletId: string): Promise<MemberPickup[]> {
  const db = createAdminClient();
  if (!db) return [];
  const since = new Date(Date.now() - 12 * 3600 * 1000).toISOString();
  const { data } = await db
    .from("pickup_orders")
    .select("id, pickup_no, status, total, lines, pickup_at, reject_reason, receipt_path, created_at, orders ( status )")
    .eq("member_id", memberId)
    .eq("outlet_id", outletId)
    .gte("created_at", since)
    .order("created_at", { ascending: false });
  return (data ?? []).map((p) => ({
    id: p.id,
    pickupNo: p.pickup_no,
    status: p.status as PickupStatus,
    kitchen: ((p.orders as unknown as { status: OrderStatus } | null)?.status ?? null) as OrderStatus | null,
    total: p.total,
    itemCount: (p.lines as Line[]).reduce((s, l) => s + l.qty, 0),
    pickupAt: p.pickup_at as PickupTime,
    rejectReason: p.reject_reason,
    hasReceipt: !!p.receipt_path,
    createdAt: p.created_at,
  }));
}

export type CashierPickup = {
  id: string;
  pickupNo: string;
  customerName: string;
  phone: string;
  status: "waiting" | "checking";
  lines: Line[];
  subtotal: number;
  total: number;
  pickupAt: PickupTime;
  note: string;
  receiptUrl: string | null;
  createdAt: string;
  receiptAt: string | null;
};

/** Pickups waiting for the cashier (staff client: RLS limits to their outlets). Screenshots get short-lived links. */
export async function loadCashierPickups(db: SupabaseClient, outletId: string): Promise<CashierPickup[]> {
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { data } = await db
    .from("pickup_orders")
    .select("id, pickup_no, customer_name, customer_phone, status, lines, subtotal, total, pickup_at, note, receipt_path, created_at, receipt_at")
    .eq("outlet_id", outletId)
    .in("status", ["waiting", "checking"])
    .gte("created_at", since)
    .order("created_at");
  const rows = data ?? [];
  const paths = rows.map((r) => r.receipt_path).filter((p): p is string => !!p);
  const urls = new Map<string, string>();
  if (paths.length) {
    const { data: signed } = await db.storage.from(RECEIPT_BUCKET).createSignedUrls(paths, 30 * 60);
    for (const s of signed ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
  }
  return rows.map((r) => ({
    id: r.id,
    pickupNo: r.pickup_no,
    customerName: r.customer_name,
    phone: r.customer_phone,
    status: r.status as "waiting" | "checking",
    lines: r.lines as Line[],
    subtotal: r.subtotal,
    total: r.total,
    pickupAt: r.pickup_at as PickupTime,
    note: r.note,
    receiptUrl: r.receipt_path ? (urls.get(r.receipt_path) ?? null) : null,
    createdAt: r.created_at,
    receiptAt: r.receipt_at,
  }));
}
