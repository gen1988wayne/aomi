/**
 * Self pickup (shared rules, safe for the browser). A member orders from the
 * pickup link, pays the cafe's own e-wallet QR and uploads the screenshot;
 * the cashier accepts it (order goes to the kitchen, bill is paid) or rejects it.
 */
export const PICKUP_TIMES = ["asap", "15", "30", "45", "60"] as const;
export type PickupTime = (typeof PICKUP_TIMES)[number];
export type PickupStatus = "waiting" | "checking" | "accepted" | "rejected" | "cancelled";

/** Pickup requests a member may have waiting at once (same limit as the database). */
export const MAX_OPEN_PICKUPS = 3;

/** Reasons offered when the cashier rejects a payment screenshot. */
export const REJECT_REASONS = ["notReceived", "wrongAmount", "unclear", "soldOut", "closed"] as const;

export const pickupPath = (outletId: string) => `/p/${outletId}`;

/** The payment method to record when accepting: TNG if switched on, else the first non-cash method. */
export function defaultPickupMethod(methods: readonly { id: string; on: boolean; cash?: boolean }[]): string | null {
  const usable = methods.filter((m) => m.on && !m.cash);
  return (usable.find((m) => m.id === "tng") ?? usable[0])?.id ?? null;
}
