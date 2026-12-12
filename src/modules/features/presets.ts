import type { FeatureId, Features } from "./features";

/**
 * "How do you serve customers?" One tap sets the feature switches to suit the
 * shop; the owner can still change any switch afterwards.
 */
export const SERVICE_STYLES = ["simple", "table", "counter", "both"] as const;
export type ServiceStyle = (typeof SERVICE_STYLES)[number];

/** The switches a style sets. Default-off extras (confirmQr) keep the owner's own choice. */
export type PresetFeatures = Omit<Features, "confirmQr">;

const ALL_ON: PresetFeatures = {
  members: true,
  callWaiter: true,
  requestBill: true,
  feedback: true,
  splitByItem: true,
  splitEqual: true,
  moveTable: true,
  shifts: true,
  phoneScanner: false,
};

const TABLE_TOOLS: FeatureId[] = ["callWaiter", "requestBill", "splitByItem", "splitEqual", "moveTable"];

export function presetFeatures(style: ServiceStyle): PresetFeatures {
  switch (style) {
    case "simple":
      // Just take orders and payments: every extra off.
      return Object.fromEntries(Object.keys(ALL_ON).map((k) => [k, false])) as PresetFeatures;
    case "counter":
      // No table tools; members and feedback help counter shops too.
      return { ...ALL_ON, ...Object.fromEntries(TABLE_TOOLS.map((k) => [k, false])) };
    case "table":
    case "both":
      return { ...ALL_ON };
  }
}

/** Which style the current switches match (null = the owner's own mix). */
export function matchStyle(f: PresetFeatures): ServiceStyle | null {
  for (const s of ["simple", "counter", "table"] as const) {
    const p = presetFeatures(s);
    if ((Object.keys(p) as (keyof PresetFeatures)[]).every((k) => p[k] === f[k])) return s;
  }
  return null;
}
