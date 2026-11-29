/**
 * "Go live in 10 minutes" checklist (shared across AOMI products: each
 * product lists its own steps). Steps tick themselves from what is already
 * set up; a few can be ticked by hand (e.g. a cafe without SST).
 */
export type SetupFacts = {
  menuItems: number;
  /** Company registration no., address or phone filled in for receipts. */
  receiptDetails: boolean;
  /** SST or service charge set. */
  taxesSet: boolean;
  /** At least one order placed from a table QR code. */
  qrOrders: number;
  /** A kitchen screen has been opened on a tablet. */
  screenPaired: boolean;
  /** At least one payment taken. */
  payments: number;
};

export type SetupStepId = "menu" | "receipt" | "taxes" | "qr" | "printer" | "kitchen" | "payment";

export type SetupStep = {
  id: SetupStepId;
  /** Where the button goes, relative to /app/o/<outlet>. */
  path: string;
  /** Help topic for the "How?" link. */
  help: string;
  /** Can be ticked by hand when it doesn't apply (e.g. no SST). */
  manual?: boolean;
};

export const SETUP_STEPS: SetupStep[] = [
  { id: "menu", path: "menu", help: "menu" },
  { id: "receipt", path: "settings?s=business", help: "settings" },
  { id: "taxes", path: "settings?s=taxes", help: "payments-taxes", manual: true },
  { id: "qr", path: "tables", help: "tables" },
  { id: "printer", path: "settings?s=printer", help: "printer", manual: true },
  { id: "kitchen", path: "kitchen", help: "kitchen", manual: true },
  { id: "payment", path: "cashier", help: "payment" },
];

/**
 * Which steps are done. `printerReady` comes from this tablet (printers are
 * set up per device); `ticked` are steps the owner marked as not needed.
 */
export function setupDone(facts: SetupFacts, printerReady: boolean, ticked: readonly SetupStepId[] = []): Record<SetupStepId, boolean> {
  const auto: Record<SetupStepId, boolean> = {
    menu: facts.menuItems > 0,
    receipt: facts.receiptDetails,
    taxes: facts.taxesSet,
    qr: facts.qrOrders > 0,
    printer: printerReady,
    kitchen: facts.screenPaired,
    payment: facts.payments > 0,
  };
  const manual = new Set(SETUP_STEPS.filter((s) => s.manual).map((s) => s.id));
  for (const id of ticked) if (manual.has(id)) auto[id] = true;
  return auto;
}

export function setupProgress(done: Record<SetupStepId, boolean>): { done: number; total: number; complete: boolean } {
  const n = SETUP_STEPS.filter((s) => done[s.id]).length;
  return { done: n, total: SETUP_STEPS.length, complete: n === SETUP_STEPS.length };
}
