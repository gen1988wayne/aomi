import { createTranslator } from "next-intl";
import en from "../../../messages/en.json";
import { AI_DAILY_LIMIT } from "@/config/ai";
import { SITE_URL } from "@/lib/site";
import { formatMoney } from "@/modules/money";
import { getPlans } from "@/modules/plans/server";

/** Re-read prices from Plans & prices at most hourly. */
export const revalidate = 3600;

const FEATURES = ["qr", "kiosk", "pickup", "pos", "kitchen", "queue", "print", "staff", "offline", "members", "popups", "menu", "reports", "brand", "langs"] as const;
const FREE_LIST = ["pos", "menu", "kitchen", "tables", "points", "reports", "brand"] as const;
const FAQ = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

const rm = (sen: number) => formatMoney(sen, "MYR").replace(/\.00$/, "");

/**
 * /llms.txt: a plain summary of AOMI Eats for AI assistants and answer engines
 * (GEO). Built from the landing page's English text and the live prices, so it
 * says the same as the page.
 */
export async function GET() {
  const t = createTranslator({ locale: "en", messages: en, namespace: "landing" });
  const tAddon = createTranslator({ locale: "en", messages: en, namespace: "settings.plan.addons" });
  const plans = await getPlans();
  const limits = { tables: plans.limits.freeTables, days: plans.limits.freeHistoryDays, n: AI_DAILY_LIMIT };
  const single = Object.entries(plans.addons).filter(([, a]) => a.sold);
  const proOnly = Object.entries(plans.addons).filter(([, a]) => !a.sold);
  const name = (id: string) => (tAddon.has(id as never) ? tAddon(id as never) : id);

  const lines = [
    "# AOMI Eats",
    "",
    `> ${t("meta.description", limits)}`,
    "",
    "AOMI Eats is a free point-of-sale (POS) system with QR table ordering for cafes, restaurants and coffee shops, made in Malaysia by AOMI. It runs in a web browser on any phone, tablet or computer. AOMI takes 0% commission on sales and shows no ads.",
    "",
    "## Key facts",
    `- Free forever plan: ${FREE_LIST.map((k) => t(`pricing.freeList.${k}`, limits)).join("; ")}.`,
    "- 0% commission from AOMI. Cafes pay only their own payment provider's fee.",
    "- No ads on the QR menu, pickup page or receipts. Customer data is never sold.",
    "- Languages: English, Bahasa Melayu, Chinese, Thai, Indonesian and Vietnamese (owner screens, customer QR menu, receipts).",
    "- Currencies per outlet: RM (MYR), USD, Thai baht, Indonesian rupiah or Vietnamese dong.",
    "- Works offline: the cashier and kitchen keep working without internet and sync later.",
    `- AOMI AI: ${t("ai.lead")} ${t("ai.note", limits)}`,
    "",
    "## How QR table ordering works",
    ...(["s1", "s2", "s3"] as const).map((k, i) => `${i + 1}. ${t(`flow.${k}.title`)}: ${t(`flow.${k}.body`)}`),
    "",
    "## Features",
    ...FEATURES.map((k) => `- ${t(`features.${k}.title`)}: ${t(`features.${k}.body`)}`),
    "",
    "## Set up in 10 minutes",
    ...(["s1", "s2", "s3", "s4"] as const).map((k, i) => `${i + 1}. ${t(`steps.${k}.title`)}: ${t(`steps.${k}.body`)}`),
    "",
    "## Pricing (per outlet)",
    "- Free forever: RM 0.",
    `- All-in Pro (every add-on): ${rm(plans.pro.monthly.MYR)}/month or ${rm(plans.pro.yearly.MYR)}/year (USD ${(plans.pro.monthly.USD / 100).toFixed(2)}/month). ${plans.trials.proDays}-day free trial.`,
    ...single.map(([id, a]) => `- ${name(id)}: ${rm(a.monthly.MYR)}/month (${plans.trials.addonDays}-day free trial).`),
    ...(proOnly.length ? [`- Only in All-in Pro: ${proOnly.map(([id]) => name(id)).join(", ")}.`] : []),
    "- Cancel anytime.",
    "",
    "## Frequently asked questions",
    ...FAQ.flatMap((n) => [`### ${t(`faq.q${n}`)}`, t(`faq.a${n}`, limits), ""]),
    "## Links",
    `- Home (English): ${SITE_URL}/`,
    `- Home (Bahasa Melayu): ${SITE_URL}/ms`,
    `- Home (Chinese): ${SITE_URL}/zh`,
    `- Home (Thai): ${SITE_URL}/th`,
    `- Home (Indonesian): ${SITE_URL}/id`,
    `- Home (Vietnamese): ${SITE_URL}/vi`,
    `- Sign up free: ${SITE_URL}/signup`,
    `- Help Centre: ${SITE_URL}/help`,
    `- Privacy Policy: ${SITE_URL}/privacy`,
    `- Terms of Service: ${SITE_URL}/terms`,
    "",
  ];
  return new Response(lines.join("\n"), { headers: { "content-type": "text/markdown; charset=utf-8" } });
}
