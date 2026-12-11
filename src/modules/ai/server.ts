import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { AI_MODEL } from "@/config/ai";
import type { Locale, NameLocale } from "@/modules/i18n/config";
import { missingFor, parseTranslations, TRANSLATE_SCHEMA, TRANSLATE_SYSTEM, translateRequest, type TranslateText, type Translated } from "./translate";
import { AI_REPLY_SCHEMA, buildSystemPrompt, parseAiReply, type AiReply } from "./assistant";
import { withFallback } from "@/modules/i18n/messages";

/** AOMI AI is on when the server has an Anthropic API key. */
export const aiEnabled = () => !!process.env.ANTHROPIC_API_KEY;

let client: Anthropic | null = null;
const getClient = () => (client ??= new Anthropic({ timeout: 45_000, maxRetries: 1 }));

const LANGUAGE: Record<Locale, string> = { en: "English", ms: "Bahasa Melayu", zh: "Simplified Chinese", th: "Thai", id: "Bahasa Indonesia", vi: "Vietnamese" };

// The fixed instructions per screen language (same text every time → cached by the API).
const prompts = new Map<Locale, string>();
async function systemPrompt(locale: Locale): Promise<string> {
  let p = prompts.get(locale);
  if (!p) {
    const messages = (await withFallback(locale)) as Record<string, unknown>;
    p = buildSystemPrompt(messages, LANGUAGE[locale]);
    prompts.set(locale, p);
  }
  return p;
}

export type AiTurn = { role: "user" | "assistant"; text: string };

/** One question → one structured answer. Returns null when the model gave nothing usable. */
export async function askModel(locale: Locale, history: AiTurn[], cafeInfo: string, question: string): Promise<AiReply | "refused" | null> {
  // Local end-to-end tests only (never set in production): a fixed answer, no API call.
  if (process.env.AOMI_AI_FAKE === "1" && process.env.NODE_ENV !== "production") return fakeReply(question);
  const messages: Anthropic.MessageParam[] = [
    ...history.map((h) => ({ role: h.role, content: h.text })),
    {
      role: "user",
      content: [
        { type: "text", text: cafeInfo },
        { type: "text", text: question },
      ],
    },
  ];
  const res = await getClient().messages.create({
    model: AI_MODEL,
    max_tokens: 4000,
    system: [{ type: "text", text: await systemPrompt(locale), cache_control: { type: "ephemeral" } }],
    output_config: { effort: "low", format: { type: "json_schema", schema: AI_REPLY_SCHEMA as unknown as Record<string, unknown> } },
    messages,
  });
  if (res.stop_reason === "refusal") return "refused";
  const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  return parseAiReply(text);
}

function fakeReply(q: string): AiReply {
  const none = null;
  if (/shift/i.test(q)) return { reply: "Turn on Shifts in Features.", links: ["settings:features", "help:shift"], handoff: false, action: { kind: "feature", feature: "shifts", on: true, summary: "Turn on Shifts" } };
  if (/sold out/i.test(q)) return { reply: "Marking it sold out.", links: ["tab:menu"], handoff: false, action: { kind: "soldOut", item: q.replace(/.*sold out\s*/i, "").trim() || "Latte", on: true, summary: "Mark sold out" } };
  if (/weather/i.test(q)) return { reply: "I can only help with AOMI.", links: [], handoff: true, action: none };
  return { reply: "Go to Taxes.\n1. Open Backend Portal\n2. Taxes", links: ["settings:taxes", "help:payments-taxes"], handoff: false, action: none };
}

/** Translate menu names (one batch). Returns [] when the model gave nothing usable. */
export async function translateModel(texts: TranslateText[], targets: readonly NameLocale[]): Promise<Translated[]> {
  if (process.env.AOMI_AI_FAKE === "1" && process.env.NODE_ENV !== "production") {
    return texts.map((t) => ({ key: t.key, names: Object.fromEntries(missingFor(t, targets).map((l) => [l, `${t.en} (${l})`.slice(0, t.max)])) }));
  }
  const res = await getClient().messages.create({
    model: AI_MODEL,
    max_tokens: 8000,
    system: [{ type: "text", text: TRANSLATE_SYSTEM, cache_control: { type: "ephemeral" } }],
    output_config: { effort: "low", format: { type: "json_schema", schema: TRANSLATE_SCHEMA as unknown as Record<string, unknown> } },
    messages: [{ role: "user", content: translateRequest(texts, targets) }],
  });
  if (res.stop_reason === "refusal") return [];
  const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  return parseTranslations(text, texts, targets);
}
