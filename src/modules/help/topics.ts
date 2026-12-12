/**
 * Help Centre topics (shared across AOMI products: new products add their own
 * topics and groups). Words live in messages/*.json under help.topics.<id>;
 * videos are linked in src/config/help-videos.ts.
 */
export const HELP_GROUPS = ["start", "daily", "setup"] as const;
export type HelpGroup = (typeof HELP_GROUPS)[number];

/** Where "Open this screen" goes, relative to /app/o/<outlet>. */
type Screen = "cashier" | "menu" | "tables" | "kitchen" | "members" | "reports" | `settings?s=${string}`;

export type HelpTopic = {
  id: string;
  group: HelpGroup;
  /** Number of numbered steps in the translation file (help.topics.<id>.s1 … sN). */
  steps: number;
  screen?: Screen;
  related: string[];
};

export const HELP_TOPICS: HelpTopic[] = [
  { id: "getting-started", group: "start", steps: 5, screen: "menu", related: ["menu", "tables", "printer"] },
  { id: "menu", group: "start", steps: 6, screen: "menu", related: ["bulk-upload", "customer-qr"] },
  { id: "menu-times", group: "setup", steps: 4, screen: "menu", related: ["menu", "customer-qr"] },
  { id: "bulk-upload", group: "start", steps: 4, screen: "menu", related: ["menu"] },
  { id: "tables", group: "start", steps: 4, screen: "tables", related: ["customer-qr", "cashier"] },
  { id: "cashier", group: "daily", steps: 5, screen: "cashier", related: ["payment", "cancel-void", "move-table"] },
  { id: "payment", group: "daily", steps: 5, screen: "cashier", related: ["split-bill", "cancel-void", "printer"] },
  { id: "split-bill", group: "daily", steps: 4, screen: "cashier", related: ["payment", "features"] },
  { id: "move-table", group: "daily", steps: 3, screen: "cashier", related: ["cashier"] },
  { id: "cancel-void", group: "daily", steps: 4, screen: "cashier", related: ["staff", "payment"] },
  { id: "shift", group: "daily", steps: 5, screen: "cashier", related: ["reports", "payment"] },
  { id: "customer-qr", group: "daily", steps: 4, screen: "tables", related: ["tables", "features"] },
  { id: "kitchen", group: "daily", steps: 6, screen: "kitchen", related: ["customer-qr", "cashier"] },
  { id: "feedback", group: "setup", steps: 4, screen: "settings?s=feedback", related: ["reports", "customer-qr"] },
  { id: "queue-display", group: "setup", steps: 4, screen: "kitchen", related: ["kitchen", "cashier"] },
  { id: "reports", group: "daily", steps: 4, screen: "reports", related: ["shift"] },
  { id: "offline", group: "daily", steps: 3, screen: "cashier", related: ["printer"] },
  { id: "members", group: "setup", steps: 5, screen: "members", related: ["payment", "customer-qr", "pickup"] },
  { id: "birthdays", group: "daily", steps: 4, screen: "members", related: ["members"] },
  { id: "phone-scanner", group: "setup", steps: 4, screen: "settings?s=scanner", related: ["members", "payment"] },
  { id: "pickup", group: "setup", steps: 5, screen: "settings?s=pickup", related: ["members", "payment"] },
  { id: "printer", group: "setup", steps: 6, screen: "settings?s=printer", related: ["payment", "offline"] },
  { id: "payments-taxes", group: "setup", steps: 5, screen: "settings?s=payments", related: ["payment"] },
  { id: "einvoice", group: "setup", steps: 5, screen: "settings?s=einvoice", related: ["payments-taxes", "reports"] },
  { id: "staff", group: "setup", steps: 4, screen: "settings?s=staff", related: ["cancel-void"] },
  { id: "features", group: "setup", steps: 3, screen: "settings?s=features", related: ["split-bill", "customer-qr"] },
  { id: "branding", group: "setup", steps: 4, screen: "settings?s=branding", related: ["customer-qr", "popups"] },
  { id: "popups", group: "setup", steps: 5, screen: "settings?s=popups", related: ["customer-qr", "menu-times", "branding"] },
  { id: "settings", group: "setup", steps: 3, screen: "settings?s=business", related: ["payments-taxes", "printer", "staff", "features"] },
];

export const findTopic = (id: string) => HELP_TOPICS.find((t) => t.id === id) ?? null;

/** The ? on a settings section opens that section's topic. */
export const SETTINGS_HELP: Record<string, string> = {
  taxes: "payments-taxes",
  payments: "payments-taxes",
  einvoice: "einvoice",
  features: "features",
  loyalty: "members",
  pickup: "pickup",
  feedback: "feedback",
  scanner: "phone-scanner",
  staff: "staff",
  pin: "staff",
  branding: "branding",
  popups: "popups",
  display: "branding",
  printer: "printer",
};

/** Lower-case, accents removed: "Café" matches "cafe". */
export function normalize(s: string): string {
  return s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** Topics whose words contain every word typed (any order). */
export function searchTopics<T extends { text: string }>(topics: T[], query: string): T[] {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (!words.length) return topics;
  return topics.filter((t) => {
    const hay = normalize(t.text);
    return words.every((w) => hay.includes(w));
  });
}
