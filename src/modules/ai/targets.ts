import { OWNER_TABS } from "@/components/owner-tabs";
import { HELP_TOPICS } from "@/modules/help/topics";
import { CAFE_SECTIONS, PORTAL_SECTIONS, settingsHref } from "@/modules/portal/links";

/**
 * Places AOMI AI can send the owner to ("Take me there" buttons). Each new
 * screen or settings section is added here so AOMI AI knows about it.
 */
export type AiTarget = {
  id: string;
  kind: "tab" | "settings" | "portal" | "help";
  /** Translation of the button label: namespace + key. */
  label: { ns: string; key: string };
  /** English description for AOMI AI (what is there). */
  about: string;
  href: (outletId: string) => string;
};

const TAB_ABOUT: Record<string, string> = {
  cashier: "Café screen → Cashier: table grid, take orders, bills, payments, split, move table, Counter (shift in/out, cash in/out, close counter), paid today, void.",
  menu: "Café screen → Menu: items, photos, prices, categories, options (size, sugar, add-ons), sold out switch, bulk upload, menus by time of day, happy hour, names in 6 languages (EN/MS/ZH/TH/ID/VI) with ✨ Translate menu (AOMI AI fills every empty name) and ✨ Translate empty names inside an item.",
  tables: "Café screen → Tables & QR: add/rename tables, table QR codes and links, Print QR (timed or permanent).",
  kitchen: "Café screen → Kitchen: open the kitchen screen on a tablet, queue number TV, self-order kiosks, kitchen printer.",
  members: "Café screen → Members: customer members, points, vouchers, birthdays.",
  reports: "Café screen → Reports: sales today / 7 / 30 days, best sellers, payment methods, busy hours, export, daily report reprint, past shifts.",
  settings: "Café screen → Settings: this tablet's printer and display (day/dark mode).",
};

const SECTION_ABOUT: Record<string, string> = {
  business: "Backend Portal → Business: business and outlet name, company registration no., SST registration no., address, phone, receipt footer.",
  taxes: "Backend Portal → Taxes: currency (RM, USD, Thai baht, Indonesian rupiah, Vietnamese dong; can only change before the first sale), tax name (SST, VAT, PB1, PPN…) with quick picks like VAT 7% or PB1 10%, tax %, service charge %, cash rounding (5 sen, 25 satang, Rp100, ₫1.000).",
  payments: "Backend Portal → Payments: payment methods on/off (Cash, TNG, GrabPay, Card, DuitNow…), add custom methods, DuitNow/pay QR image.",
  einvoice: "Backend Portal → e-Invoice: customers ask for a tax invoice by scanning the QR printed on their receipt (until the end of the receipt's month). Malaysia: LHDN MyInvois e-Invoice; the café fills in its TIN, MSIC code and business activity, issues each request in MyInvois / SQL / Bukku, marks it Issued, and by the 7th downloads the consolidated e-Invoice (buyer General Public, receipts under RM10,000) for the rest of last month. Thailand: full tax invoice (tax ID + branch). Vietnam: e-invoice (tax code). Indonesia: none (restaurants charge PB1, no Faktur Pajak). Downloads: requests CSV and consolidated CSV.",
  features: "Backend Portal → Features: switch features on/off (members, call waiter, request bill, feedback, split bill, move table, shifts, phone scanner), customer languages, 'How do you serve customers?' quick setup.",
  staff: "Backend Portal → Staff (owner only): add staff with name, Staff ID, role and PIN; change roles; remove staff.",
  loyalty: "Backend Portal → Loyalty: points per RM, stamps, vouchers.",
  feedback: "Backend Portal → Feedback: ask customers for feedback after payment, Google review link.",
  pickup: "Backend Portal → Self pickup: takeaway / self-pickup ordering page and its settings.",
  scanner: "Backend Portal → Phone scanner: use phones to scan member QR codes.",
  branding: "Backend Portal → Branding: logo, cover photo, voucher images, brand colour, customer page look.",
  popups: "Backend Portal → Pop-ups: a pop-up (picture + short text in any of the 6 languages + a button) customers see when they open the QR menu, self-pickup page or kiosk. Button can close, open a menu item (order now), open a category or a web link. Each pop-up has an on/off switch, start/end dates, days and hours, and how often (every visit / once a day / only once). Templates: new item, happy hour, closed today, festive, follow us. Free plan: 1 pop-up on at a time; All-in Pro: unlimited.",
  plan: "Backend Portal → Plan & add-ons (owner only): All-in Pro, add-ons, free trial, billing.",
  printer: "Café screen → Settings → Printer: set up the receipt printer step by step, test print, open cash drawer.",
  display: "Café screen → Settings → Display: day mode or dark mode.",
};

export const AI_TARGETS: AiTarget[] = [
  ...OWNER_TABS.filter((t) => t !== "settings").map<AiTarget>((t) => ({
    id: `tab:${t}`,
    kind: "tab",
    label: { ns: "owner.tabs", key: t },
    about: TAB_ABOUT[t] ?? t,
    href: (o) => `/app/o/${o}/${t}`,
  })),
  ...[...PORTAL_SECTIONS, ...CAFE_SECTIONS].map<AiTarget>((s) => ({
    id: `settings:${s}`,
    kind: "settings",
    label: { ns: "settings.nav", key: s },
    about: SECTION_ABOUT[s] ?? s,
    href: (o) => settingsHref(o, s),
  })),
  { id: "portal:menu", kind: "portal", label: { ns: "ai.places", key: "portalMenu" }, about: "Backend Portal → Menu: edit the menu from the owner's phone.", href: (o) => `/portal/o/${o}/menu` },
  { id: "portal:reports", kind: "portal", label: { ns: "ai.places", key: "portalReports" }, about: "Backend Portal → Reports: sales reports on the owner's phone.", href: (o) => `/portal/o/${o}/reports` },
  { id: "portal:today", kind: "portal", label: { ns: "portal.nav", key: "today" }, about: "Backend Portal → Today's sales: live sales across outlets, WhatsApp daily summary.", href: () => `/portal/today` },
  { id: "portal:account", kind: "portal", label: { ns: "portal.nav", key: "account" }, about: "Backend Portal → Logins: change the business email/password, the owner's own ID and PIN.", href: () => `/portal/account` },
  ...HELP_TOPICS.map<AiTarget>((h) => ({
    id: `help:${h.id}`,
    kind: "help",
    label: { ns: `help.topics.${h.id}`, key: "title" },
    about: `Help Centre topic “${h.id}” with step-by-step guide and video.`,
    href: (o) => `/help/${h.id}?o=${o}`,
  })),
];

export const AI_TARGET_IDS = AI_TARGETS.map((t) => t.id);
export const findAiTarget = (id: string) => AI_TARGETS.find((t) => t.id === id) ?? null;
