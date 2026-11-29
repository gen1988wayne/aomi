import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { SetupFacts } from "./checklist";

/** What is already set up at this outlet (for the checklist). */
export async function loadSetupFacts(outletId: string): Promise<SetupFacts> {
  const db = (await createClient())!;
  const [o, items, qr, screens, bills] = await Promise.all([
    db.from("outlets").select("company_reg_no, address, phone, sst_bp, service_charge_bp").eq("id", outletId).single(),
    db.from("menu_items").select("id", { count: "exact", head: true }).eq("outlet_id", outletId),
    db.from("orders").select("id", { count: "exact", head: true }).eq("outlet_id", outletId).eq("source", "qr"),
    db.from("kitchen_screens").select("id", { count: "exact", head: true }).eq("outlet_id", outletId).not("last_seen_at", "is", null),
    db.from("bills").select("id", { count: "exact", head: true }).eq("outlet_id", outletId),
  ]);
  const r = o.data;
  return {
    menuItems: items.count ?? 0,
    receiptDetails: !!(r && (r.company_reg_no || r.address || r.phone)),
    taxesSet: !!(r && (r.sst_bp > 0 || r.service_charge_bp > 0)),
    qrOrders: qr.count ?? 0,
    screenPaired: (screens.count ?? 0) > 0,
    payments: bills.count ?? 0,
  };
}
