import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { readCustomerLanguages, readFeatures, type CustomerLanguages } from "@/modules/features/features";
import { ALERT_MAX, summarizeRatings, type FeedbackSummary } from "./feedback";

export type FeedbackOutlet = { id: string; businessName: string; outletName: string; brandColor: string; logoPath: string | null; googleUrl: string | null; languages: CustomerLanguages; theme: "light" | "dark" };

/** Public info for the feedback page (null if feedback is off, the outlet is unknown or suspended). */
export async function loadFeedbackOutlet(outletId: string): Promise<FeedbackOutlet | null> {
  if (!/^[0-9a-f-]{36}$/i.test(outletId)) return null;
  const db = createAdminClient();
  if (!db) return null;
  const { data: o } = await db.from("outlets").select("id, name, brand_color, logo_path, google_review_url, features, theme, businesses ( name, suspended_at )").eq("id", outletId).maybeSingle();
  if (!o) return null;
  const biz = o.businesses as unknown as { name: string; suspended_at: string | null };
  if (biz.suspended_at || !readFeatures(o.features).feedback) return null;
  return {
    id: o.id,
    businessName: biz.name,
    outletName: o.name,
    brandColor: o.brand_color,
    logoPath: o.logo_path,
    googleUrl: o.google_review_url,
    languages: readCustomerLanguages(o.features),
    theme: o.theme === "dark" ? "dark" : "light",
  };
}

export type FeedbackRow = { id: string; rating: number; comment: string; contact: string; tableLabel: string | null; source: "table" | "link"; openedGoogle: boolean; createdAt: string };

const COLS = "id, rating, comment, contact, table_label, source, opened_google, created_at";
const toRow = (r: { id: string; rating: number; comment: string; contact: string; table_label: string | null; source: string; opened_google: boolean; created_at: string }): FeedbackRow => ({
  id: r.id,
  rating: r.rating,
  comment: r.comment,
  contact: r.contact,
  tableLabel: r.table_label,
  source: r.source === "table" ? "table" : "link",
  openedGoogle: r.opened_google,
  createdAt: r.created_at,
});

/** Ratings since `sinceIso` (staff client: RLS keeps it to their outlets). */
export async function loadFeedback(db: SupabaseClient, outletId: string, sinceIso: string): Promise<{ summary: FeedbackSummary; recent: FeedbackRow[]; googleClicks: number }> {
  const { data } = await db.from("feedback").select(COLS).eq("outlet_id", outletId).gte("created_at", sinceIso).order("created_at", { ascending: false }).limit(1000);
  const rows = (data ?? []).map(toRow);
  return { summary: summarizeRatings(rows.map((r) => r.rating)), recent: rows.slice(0, 30), googleClicks: rows.filter((r) => r.openedGoogle).length };
}

/** Low ratings from the last 2 hours, for the cashier to act on. */
export async function loadLowFeedback(db: SupabaseClient, outletId: string): Promise<FeedbackRow[]> {
  const since = new Date(Date.now() - 2 * 3600_000).toISOString();
  const { data } = await db.from("feedback").select(COLS).eq("outlet_id", outletId).lte("rating", ALERT_MAX).gte("created_at", since).order("created_at");
  return (data ?? []).map(toRow);
}
