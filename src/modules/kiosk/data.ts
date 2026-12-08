import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadPublicMenu, type PublicMenu } from "@/modules/ordering/public";

const TOKEN_RE = /^[A-Za-z0-9_-]{16,40}$/;

export type Kiosk = { id: string; name: string; outletId: string; menu: PublicMenu };

/** The kiosk behind a pairing link, with its outlet's menu right now (prices, hours, sold out). */
export async function loadKiosk(token: string, touch = false): Promise<Kiosk | null> {
  if (!TOKEN_RE.test(token)) return null;
  const db = createAdminClient();
  if (!db) return null;
  const { data: k } = await db.from("kiosks").select("id, name, outlet_id").eq("token", token).maybeSingle();
  if (!k) return null;
  const menu = await loadPublicMenu(k.outlet_id);
  if (!menu) return null;
  if (touch) await db.from("kiosks").update({ last_seen_at: new Date().toISOString() }).eq("id", k.id);
  return { id: k.id, name: k.name, outletId: k.outlet_id, menu };
}
