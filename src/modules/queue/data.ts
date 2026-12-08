import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { readCustomerLanguages, type CustomerLanguages } from "@/modules/features/features";
import { queueBoard, type QueueBoard, type QueueShow } from "./queue";

const TOKEN_RE = /^[A-Za-z0-9_-]{16,40}$/;

export type QueueDisplay = {
  id: string;
  outletId: string;
  show: QueueShow;
  businessName: string;
  outletName: string;
  brandColor: string;
  logoPath: string | null;
  languages: CustomerLanguages;
};

/** The paired display for this secret link (null if unknown, removed or the business is suspended). */
export async function loadQueueDisplay(token: string): Promise<QueueDisplay | null> {
  if (!TOKEN_RE.test(token)) return null;
  const db = createAdminClient();
  if (!db) return null;
  const { data } = await db
    .from("queue_displays")
    .select("id, outlet_id, show, outlets ( name, brand_color, logo_path, features, businesses ( name, suspended_at ) )")
    .eq("token", token)
    .maybeSingle();
  if (!data) return null;
  const o = data.outlets as unknown as { name: string; brand_color: string; logo_path: string | null; features: unknown; businesses: { name: string; suspended_at: string | null } };
  if (o.businesses.suspended_at) return null;
  return {
    id: data.id,
    outletId: data.outlet_id,
    show: data.show === "counter" ? "counter" : "all",
    businessName: o.businesses.name,
    outletName: o.name,
    brandColor: o.brand_color,
    logoPath: o.logo_path,
    languages: readCustomerLanguages(o.features),
  };
}

/** Numbers to show now (orders from the last 12 hours, not cancelled). */
export async function loadQueueBoard(display: QueueDisplay): Promise<QueueBoard> {
  const db = createAdminClient()!;
  const since = new Date(Date.now() - 12 * 3600_000).toISOString();
  const [{ data }] = await Promise.all([
    db
      .from("orders")
      .select("order_no, status, table_id, status_changed_at")
      .eq("outlet_id", display.outletId)
      .is("cancelled_at", null)
      .neq("status", "served")
      .gte("created_at", since),
    db.from("queue_displays").update({ last_seen_at: new Date().toISOString() }).eq("id", display.id),
  ]);
  return queueBoard(
    (data ?? []).map((r) => ({ orderNo: r.order_no, status: r.status, tableId: r.table_id, statusChangedAt: r.status_changed_at })),
    display.show,
  );
}
