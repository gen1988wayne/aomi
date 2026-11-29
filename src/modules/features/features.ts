/**
 * Optional features each outlet can switch on or off (Settings → Features),
 * so a simple shop isn't shown buttons it doesn't use. Everything is on
 * unless the owner switches it off; a feature added later starts on.
 * Shared across AOMI products: new products add their own ids here.
 */
export const FEATURES = ["callWaiter", "requestBill", "splitByItem", "splitEqual", "moveTable", "shifts"] as const;
export type FeatureId = (typeof FEATURES)[number];
export type Features = Record<FeatureId, boolean>;

/** Where each feature shows up (groups the switches in Settings). */
export const FEATURE_GROUPS: Record<"customer" | "cashier", readonly FeatureId[]> = {
  customer: ["callWaiter", "requestBill"],
  cashier: ["splitByItem", "splitEqual", "moveTable", "shifts"],
};

/** Read the stored value (outlets.features); anything missing or unreadable counts as on. */
export function readFeatures(raw: unknown): Features {
  const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return Object.fromEntries(FEATURES.map((f) => [f, obj[f] !== false])) as Features;
}

/** What to store: known features only, as true/false. */
export function cleanFeatures(input: unknown): Features {
  const obj = input && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  return Object.fromEntries(FEATURES.map((f) => [f, obj[f] !== false])) as Features;
}
