import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { readFeatures } from "@/modules/features/features";

export type ScannerPhone = { id: string; name: string; outletName: string; businessName: string; brandColor: string; on: boolean };

const TOKEN_RE = /^[A-Za-z0-9_-]{16,40}$/;

/** The paired phone for this secret link (null if unknown or removed). */
export async function loadScannerPhone(token: string): Promise<ScannerPhone | null> {
  if (!TOKEN_RE.test(token)) return null;
  const db = createAdminClient();
  if (!db) return null;
  const { data } = await db
    .from("scanner_devices")
    .select("id, name, outlets ( name, brand_color, features, businesses ( name ) )")
    .eq("token", token)
    .maybeSingle();
  if (!data) return null;
  const o = data.outlets as unknown as { name: string; brand_color: string; features: unknown; businesses: { name: string } };
  return { id: data.id, name: data.name, outletName: o.name, businessName: o.businesses.name, brandColor: o.brand_color, on: readFeatures(o.features).phoneScanner };
}
