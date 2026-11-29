import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSound, type SoundId } from "./sound-ids";
import { ticketsForScreen, type OrderStatus, type Ticket } from "./tickets";

const TOKEN_RE = /^[A-Za-z0-9_-]{16,40}$/;

export type KitchenScreen = {
  id: string;
  outletId: string;
  name: string;
  sound: SoundId;
  categoryIds: string[] | null;
  businessName: string;
};

export async function loadScreen(token: string): Promise<KitchenScreen | null> {
  if (!TOKEN_RE.test(token)) return null;
  const db = createAdminClient();
  if (!db) return null;
  const { data } = await db
    .from("kitchen_screens")
    .select("id, outlet_id, name, sound, category_ids, businesses ( name )")
    .eq("token", token)
    .maybeSingle();
  if (!data) return null;
  return {
    id: data.id,
    outletId: data.outlet_id,
    name: data.name,
    sound: isSound(data.sound) ? data.sound : "bell",
    categoryIds: data.category_ids,
    businessName: (data.businesses as unknown as { name: string }).name,
  };
}

/** Open (not served, not cancelled) tickets from the last 24 hours for one screen. */
export async function loadTickets(screen: KitchenScreen): Promise<Ticket[]> {
  const db = createAdminClient()!;
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const [{ data, error }, { data: states }] = await Promise.all([
    db
      .from("orders")
      .select("id, order_no, table_label, customer_name, status, created_at, order_lines ( position, qty, name, name_zh, options, note, category_id )")
      .eq("outlet_id", screen.outletId)
      .is("cancelled_at", null)
      .neq("status", "served")
      .gte("created_at", since)
      .order("created_at"),
    // This screen's own progress on each order (kitchen routing).
    db.from("kitchen_ticket_states").select("order_id, status").eq("screen_id", screen.id).gte("changed_at", since),
    db.from("kitchen_screens").update({ last_seen_at: new Date().toISOString() }).eq("id", screen.id),
  ]);
  if (error) throw error;
  type L = { position: number; qty: number; name: string; name_zh: string; options: { choice: string }[]; note: string; category_id: string | null };
  const mine = new Map((states ?? []).map((st) => [st.order_id as string, st.status as OrderStatus]));
  const tickets: Ticket[] = (data ?? []).map((o) => ({
    id: o.id,
    orderNo: o.order_no,
    tableLabel: o.table_label,
    customerName: o.customer_name,
    status: mine.get(o.id) ?? (o.status as OrderStatus),
    createdAt: o.created_at,
    lines: (o.order_lines as L[])
      .sort((a, b) => a.position - b.position)
      .map((l) => ({ qty: l.qty, name: l.name, name_zh: l.name_zh, options: l.options ?? [], note: l.note, categoryId: l.category_id })),
  }));
  return ticketsForScreen(tickets, screen.categoryIds);
}

/** Move this screen's part of an order. The order must belong to the screen's outlet. */
export async function moveTicketForScreen(token: string, orderId: string, status: OrderStatus): Promise<boolean> {
  const screen = await loadScreen(token);
  if (!screen || !/^[0-9a-f-]{36}$/i.test(orderId)) return false;
  const db = createAdminClient()!;
  const { data, error } = await db.rpc("move_station_ticket", { p_screen: screen.id, p_order: orderId, p_status: status });
  return !error && data === true;
}
