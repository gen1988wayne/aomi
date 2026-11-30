import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { optionGroupsSchema, type OptionGroup } from "@/modules/menu/menu";
import { isCurrencyCode, type CurrencyCode } from "@/modules/money";
import { readCustomerLanguages, readFeatures, type CustomerLanguages, type Features } from "@/modules/features/features";

export type PublicItem = {
  id: string;
  categoryId: string | null;
  name: string;
  name_ms: string;
  name_zh: string;
  description: string;
  price: number;
  photoPath: string | null;
  optionGroups: OptionGroup[];
};

export type PublicTable = {
  table: { id: string; label: string };
  outlet: {
    id: string;
    name: string;
    currency: CurrencyCode;
    brandColor: string;
    theme: "light" | "dark";
    logoPath: string | null;
    coverPath: string | null;
    voucherPaths: string[];
    features: Features;
    languages: CustomerLanguages;
  };
  businessName: string;
  showPoweredBy: boolean;
  categories: { id: string; name: string; name_ms: string; name_zh: string }[];
  /** Sold-out items are left out: they disappear from the QR menu. */
  items: PublicItem[];
};

const TOKEN_RE = /^[A-Za-z0-9_-]{16,40}$/;

/** Everything the public QR page shows, looked up by the table's secret token. */
export async function loadPublicTable(token: string): Promise<PublicTable | null> {
  if (!TOKEN_RE.test(token)) return null;
  const db = createAdminClient();
  if (!db) return null;
  const { data: t } = await db
    .from("dining_tables")
    .select("id, label, outlet_id, outlets ( id, name, currency, brand_color, theme, logo_path, cover_path, voucher_paths, features, businesses ( name ) )")
    .eq("qr_token", token)
    .maybeSingle();
  if (!t) return null;
  const o = t.outlets as unknown as {
    id: string; name: string; currency: string; brand_color: string; theme: string;
    logo_path: string | null; cover_path: string | null; voucher_paths: string[]; features: unknown; businesses: { name: string };
  };
  const [cats, items, addon] = await Promise.all([
    db.from("menu_categories").select("id, name, name_ms, name_zh").eq("outlet_id", o.id).order("sort"),
    db
      .from("menu_items")
      .select("id, category_id, name, name_ms, name_zh, description, price, photo_path, option_groups")
      .eq("outlet_id", o.id)
      .eq("sold_out", false)
      .order("sort"),
    db.rpc("has_addon", { p_outlet: o.id, p_addon: "remove_branding" }),
  ]);
  return {
    table: { id: t.id, label: t.label },
    outlet: {
      id: o.id,
      name: o.name,
      currency: isCurrencyCode(o.currency) ? o.currency : "MYR",
      brandColor: o.brand_color,
      theme: o.theme === "dark" ? "dark" : "light",
      logoPath: o.logo_path,
      coverPath: o.cover_path,
      voucherPaths: o.voucher_paths ?? [],
      features: readFeatures(o.features),
      languages: readCustomerLanguages(o.features),
    },
    businessName: o.businesses.name,
    showPoweredBy: addon.data !== true,
    categories: cats.data ?? [],
    items: (items.data ?? []).map((r) => ({
      id: r.id,
      categoryId: r.category_id,
      name: r.name,
      name_ms: r.name_ms,
      name_zh: r.name_zh,
      description: r.description,
      price: r.price,
      photoPath: r.photo_path,
      optionGroups: optionGroupsSchema.catch([]).parse(r.option_groups),
    })),
  };
}

export type CustomerOrder = { id: string; orderNo: string; status: "new" | "preparing" | "ready" | "served"; itemCount: number; createdAt: string };

export type CallKind = "waiter" | "bill";
export type CustomerStatus = { orders: CustomerOrder[]; calls: CallKind[] };

/** This browser's orders at this table today (not cancelled), and the table's waiting staff calls. */
export async function loadCustomerStatus(token: string, session: string): Promise<CustomerStatus> {
  const none: CustomerStatus = { orders: [], calls: [] };
  if (!TOKEN_RE.test(token)) return none;
  const db = createAdminClient();
  if (!db) return none;
  const { data: t } = await db.from("dining_tables").select("id").eq("qr_token", token).maybeSingle();
  if (!t) return none;
  const since = new Date(Date.now() - 12 * 3600 * 1000).toISOString();
  const { data: callRows } = await db.from("table_calls").select("kind").eq("table_id", t.id).is("done_at", null).gte("created_at", since);
  const calls = (callRows ?? []).map((c) => c.kind as CallKind);
  if (!/^[0-9a-f-]{36}$/i.test(session)) return { orders: [], calls };
  const { data } = await db
    .from("orders")
    .select("id, order_no, status, created_at, order_lines ( qty )")
    .eq("table_id", t.id)
    .eq("customer_session", session)
    .is("cancelled_at", null)
    .gte("created_at", since)
    .order("created_at");
  const orders = (data ?? []).map((o) => ({
    id: o.id,
    orderNo: o.order_no,
    status: o.status,
    createdAt: o.created_at,
    itemCount: (o.order_lines as { qty: number }[]).reduce((s, l) => s + l.qty, 0),
  }));
  return { orders, calls };
}
