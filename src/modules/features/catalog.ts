import type { FeatureId } from "./features";

/**
 * Every optional feature in one list, for Settings → Features and the AOMI
 * crew's "Owner voice" page. switch: a simple on/off (outlets.features);
 * setup: where its own settings live (relative to /app/o/<outlet>).
 */
export type CatalogEntry = { id: string; group: "ordering" | "cashier" | "customers" | "kitchen"; icon: string; switch?: FeatureId; setup?: string };

export const FEATURE_CATALOG: CatalogEntry[] = [
  { id: "callWaiter", group: "ordering", icon: "🔔", switch: "callWaiter" },
  { id: "requestBill", group: "ordering", icon: "🧾", switch: "requestBill" },
  { id: "confirmQr", group: "ordering", icon: "✅", switch: "confirmQr" },
  { id: "pickup", group: "ordering", icon: "🛍", setup: "settings?s=pickup" },
  { id: "menuTimes", group: "ordering", icon: "🕒", setup: "menu" },
  { id: "splitByItem", group: "cashier", icon: "✂️", switch: "splitByItem" },
  { id: "splitEqual", group: "cashier", icon: "➗", switch: "splitEqual" },
  { id: "moveTable", group: "cashier", icon: "↔️", switch: "moveTable" },
  { id: "shifts", group: "cashier", icon: "💵", switch: "shifts" },
  { id: "phoneScanner", group: "cashier", icon: "📱", switch: "phoneScanner", setup: "settings?s=scanner" },
  { id: "members", group: "customers", icon: "⭐", switch: "members", setup: "settings?s=loyalty" },
  { id: "feedback", group: "customers", icon: "💬", switch: "feedback", setup: "settings?s=feedback" },
  { id: "popups", group: "customers", icon: "📣", setup: "settings?s=popups" },
  { id: "kitchenScreens", group: "kitchen", icon: "👨‍🍳", setup: "kitchen" },
  { id: "queueDisplay", group: "kitchen", icon: "📺", setup: "kitchen" },
  { id: "kiosk", group: "kitchen", icon: "🖥", setup: "kitchen" },
];

export const CATALOG_GROUPS = ["ordering", "cashier", "customers", "kitchen"] as const;
export const CATALOG_IDS = FEATURE_CATALOG.map((e) => e.id);
