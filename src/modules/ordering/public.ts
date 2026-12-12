import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { optionGroupsSchema, type OptionGroup } from "@/modules/menu/menu";
import { isCurrencyCode, type CurrencyCode } from "@/modules/money";
import { priceCart, type CartLine, type PricedLine } from "./ordering";
import { loadTiming, priceNow, promotionsNow } from "@/modules/menu/timed";
import { readCustomerLanguages, readFeatures, type CustomerLanguages, type Features } from "@/modules/features/features";
import { customerPopups, type CustomerPopups } from "@/modules/popups/data";

export type PublicItem = {
  id: string;
  categoryId: string | null;
  name: string;
  name_ms: string;
  name_zh: string;
  name_th: string;
  name_id: string;
  name_vi: string;
  description: string;
  price: number;
  photoPath: string | null;
  optionGroups: OptionGroup[];
  /** Price before a happy-hour discount (only set while one applies). */
  basePrice?: number;
};

export type PublicTable = {
  table: { id: string; label: string };
  /** How this QR works: the table's permanent one, or a timed print (until expiresAt / payment). expired = no more orders. */
  qr: { timed: boolean; expiresAt: string | null; untilPaid: boolean; expired: boolean };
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
  categories: { id: string; name: string; name_ms: string; name_zh: string; name_th: string; name_id: string; name_vi: string }[];
  /** Sold-out items and items outside their category's hours are left out. */
  items: PublicItem[];
  /** Promotions running now (banner). */
  promotions: { name: string; name_ms: string; name_zh: string; name_th: string; name_id: string; name_vi: string; percentBp: number; to: string }[];
  /** Pop-ups running now (each page picks the ones for its place). */
  popups: CustomerPopups;
};

const TOKEN_RE = /^[A-Za-z0-9_-]{16,40}$/;

export type PublicMenu = Omit<PublicTable, "table" | "qr">;

type ResolvedToken = { table_id: string; outlet_id: string; label: string; timed: boolean; expires_at: string | null; until_paid: boolean; expired: boolean };

/** A customer link → its table: the table's permanent QR or a timed print. */
async function resolveToken(token: string): Promise<ResolvedToken | null> {
  if (!TOKEN_RE.test(token)) return null;
  const db = createAdminClient();
  if (!db) return null;
  const { data } = await db.rpc("resolve_table_token", { p_token: token });
  return ((data ?? []) as ResolvedToken[])[0] ?? null;
}

type OutletRow = {
  id: string; name: string; currency: string; brand_color: string; theme: string;
  logo_path: string | null; cover_path: string | null; voucher_paths: string[]; features: unknown; businesses: { name: string; suspended_at: string | null };
};
const OUTLET_COLUMNS = "id, name, currency, brand_color, theme, logo_path, cover_path, voucher_paths, features, businesses ( name, suspended_at )";

/** Everything the public QR page shows, looked up by the table's secret token. */
export async function loadPublicTable(token: string): Promise<PublicTable | null> {
  const r = await resolveToken(token);
  const db = createAdminClient();
  if (!r || !db) return null;
  const { data: row } = await db.from("outlets").select(OUTLET_COLUMNS).eq("id", r.outlet_id).maybeSingle();
  const o = row as unknown as OutletRow | null;
  // Suspended businesses don't take orders.
  if (!o || o.businesses.suspended_at) return null;
  const menu = await menuFor(o);
  return { table: { id: r.table_id, label: r.label }, qr: { timed: r.timed, expiresAt: r.expires_at, untilPaid: r.until_paid, expired: r.expired }, ...menu };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The outlet's public menu and branding, by outlet id (self-pickup page). */
export async function loadPublicMenu(outletId: string): Promise<PublicMenu | null> {
  if (!UUID_RE.test(outletId)) return null;
  const db = createAdminClient();
  if (!db) return null;
  const { data: o } = await db.from("outlets").select(OUTLET_COLUMNS).eq("id", outletId).maybeSingle();
  if (!o || (o as unknown as OutletRow).businesses.suspended_at) return null;
  return menuFor(o as unknown as OutletRow);
}

async function menuFor(o: OutletRow): Promise<PublicMenu> {
  const db = createAdminClient()!;
  const [cats, items, addon, timing, popupLimit] = await Promise.all([
    db.from("menu_categories").select("id, name, name_ms, name_zh, name_th, name_id, name_vi").eq("outlet_id", o.id).order("sort"),
    db
      .from("menu_items")
      .select("id, category_id, name, name_ms, name_zh, name_th, name_id, name_vi, description, price, photo_path, option_groups")
      .eq("outlet_id", o.id)
      .eq("sold_out", false)
      .order("sort"),
    db.rpc("has_addon", { p_outlet: o.id, p_addon: "remove_branding" }),
    loadTiming(db, o.id),
    db.rpc("popup_limit", { p_outlet: o.id }),
  ]);
  // Menus by time of day and happy-hour prices, decided here (never on the phone).
  const now = priceNow((items.data ?? []).map((r) => ({ id: r.id, categoryId: r.category_id, price: r.price })), timing);
  const shownItems = (items.data ?? []).filter((r) => now.get(r.id)?.available !== false);
  const popups = await customerPopups(db, o.id, timing.timezone, {
    items: new Set(shownItems.map((r) => r.id)),
    categories: new Set(shownItems.map((r) => r.category_id).filter((c): c is string => !!c)),
  });
  // A lowered plan (e.g. All-in Pro ended) shows only as many as the plan allows.
  if (typeof popupLimit.data === "number") popups.list = popups.list.slice(0, popupLimit.data);
  return {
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
    promotions: promotionsNow(timing).map((p) => ({ name: p.name, name_ms: p.name_ms, name_zh: p.name_zh, name_th: p.name_th ?? "", name_id: p.name_id ?? "", name_vi: p.name_vi ?? "", percentBp: p.percentBp, to: p.to })),
    popups,
    items: shownItems.map((r) => ({
      id: r.id,
      categoryId: r.category_id,
      name: r.name,
      name_ms: r.name_ms,
      name_zh: r.name_zh,
      name_th: r.name_th,
      name_id: r.name_id,
      name_vi: r.name_vi,
      description: r.description,
      price: now.get(r.id)?.price ?? r.price,
      ...(now.get(r.id)?.promo ? { basePrice: r.price } : {}),
      photoPath: r.photo_path,
      optionGroups: optionGroupsSchema.catch([]).parse(r.option_groups),
    })),
  };
}

export type CustomerOrder = { id: string; orderNo: string; status: "new" | "preparing" | "ready" | "served"; itemCount: number; createdAt: string };

export type CallKind = "waiter" | "bill";
/** An order waiting for staff to accept it (or just rejected). */
export type HeldOrder = { id: string; itemCount: number; createdAt: string; rejected: boolean };
/** paid: every item this phone ordered has been paid (then the page asks for feedback). */
export type CustomerStatus = { orders: CustomerOrder[]; calls: CallKind[]; paid: boolean; held: HeldOrder[] };

/** This browser's orders at this table today (not cancelled), and the table's waiting staff calls. */
export async function loadCustomerStatus(token: string, session: string): Promise<CustomerStatus> {
  const none: CustomerStatus = { orders: [], calls: [], paid: false, held: [] };
  if (!TOKEN_RE.test(token)) return none;
  const db = createAdminClient();
  if (!db) return none;
  const r = await resolveToken(token);
  const t = r ? { id: r.table_id } : null;
  if (!t) return none;
  const since = new Date(Date.now() - 12 * 3600 * 1000).toISOString();
  const { data: callRows } = await db.from("table_calls").select("kind").eq("table_id", t.id).is("done_at", null).gte("created_at", since);
  const calls = (callRows ?? []).map((c) => c.kind as CallKind);
  if (!/^[0-9a-f-]{36}$/i.test(session)) return { orders: [], calls, paid: false, held: [] };
  // Waiting for staff, or rejected in the last 30 minutes (accepted ones are in orders).
  const recent = new Date(Date.now() - 30 * 60 * 1000).toISOString();
  const { data: heldRows } = await db
    .from("qr_pending")
    .select("id, lines, created_at, decided_at, rejected")
    .eq("table_id", t.id)
    .eq("customer_session", session)
    .gte("created_at", since)
    .or(`decided_at.is.null,and(rejected.eq.true,decided_at.gte.${recent})`)
    .order("created_at");
  const held = (heldRows ?? []).map((h) => ({
    id: h.id,
    createdAt: h.created_at,
    rejected: h.rejected,
    itemCount: ((h.lines ?? []) as { qty: number }[]).reduce((s, l) => s + l.qty, 0),
  }));
  const { data } = await db
    .from("orders")
    .select("id, order_no, status, created_at, order_lines ( qty, bill_id )")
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
  const lines = (data ?? []).flatMap((o) => o.order_lines as { bill_id: string | null }[]);
  // Not "paid" while an order still waits for staff (no feedback request yet).
  const waiting = held.some((h) => !h.rejected);
  return { orders, calls, paid: !waiting && lines.length > 0 && lines.every((l) => l.bill_id), held };
}

export type ServerPriced =
  | { ok: true; lines: PricedLine[] }
  | { ok: false; error: "soldOut" | "changed"; itemId?: string };

/** Price a customer's cart from the server's menu (never trust the phone's prices). */
export async function priceCustomerCart(menu: PublicMenu, cart: CartLine[]): Promise<ServerPriced> {
  const db = createAdminClient()!;
  // Sold-out items are not in menu.items; look them up so the message can say "sold out".
  const ids = [...new Set(cart.map((l) => l.itemId))];
  const { data: rows } = await db.from("menu_items").select("id, sold_out").eq("outlet_id", menu.outlet.id).in("id", ids);
  const soldOut = new Set((rows ?? []).filter((r) => r.sold_out).map((r) => r.id));
  const priced = priceCart(cart, [
    ...menu.items.map((i) => ({ id: i.id, price: i.price, soldOut: false, optionGroups: i.optionGroups })),
    ...[...soldOut].map((id) => ({ id, price: 0, soldOut: true, optionGroups: [] })),
  ]);
  if (!priced.ok) return { ok: false, error: priced.error === "soldOut" ? "soldOut" : "changed", itemId: priced.itemId };
  return { ok: true, lines: priced.lines };
}

/** The bill this phone's orders at this table were paid on (latest), for feedback. */
export async function sessionBill(token: string, session: string): Promise<{ outletId: string; tableLabel: string; billId: string | null } | null> {
  if (!TOKEN_RE.test(token) || !/^[0-9a-f-]{36}$/i.test(session)) return null;
  const db = createAdminClient();
  if (!db) return null;
  const r = await resolveToken(token);
  const t = r ? { id: r.table_id, label: r.label, outlet_id: r.outlet_id } : null;
  if (!t) return null;
  const since = new Date(Date.now() - 12 * 3600 * 1000).toISOString();
  const { data } = await db
    .from("orders")
    .select("order_lines ( bill_id, bills ( id, paid_at, voided_at ) )")
    .eq("table_id", t.id)
    .eq("customer_session", session)
    .is("cancelled_at", null)
    .gte("created_at", since);
  type L = { bill_id: string | null; bills: { id: string; paid_at: string; voided_at: string | null } | null };
  const bills = (data ?? []).flatMap((o) => o.order_lines as unknown as L[]).map((l) => l.bills).filter((b): b is NonNullable<L["bills"]> => !!b && !b.voided_at);
  bills.sort((a, b) => b.paid_at.localeCompare(a.paid_at));
  return { outletId: t.outlet_id, tableLabel: t.label, billId: bills[0]?.id ?? null };
}
