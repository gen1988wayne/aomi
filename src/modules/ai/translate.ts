/**
 * AOMI AI menu translate: fill the empty other-language names of menu items,
 * option groups, choices and categories from the English name.
 * Pure helpers (no API calls) so they can be tested.
 */
import type { NameLocale } from "@/modules/i18n/config";

/** One name to translate. `have` = the names already typed (never overwritten). */
export type TranslateText = { key: string; en: string; have: Partial<Record<NameLocale, string>>; max: number };
/** What came back for one name: only the languages that were empty. */
export type Translated = { key: string; names: Partial<Record<NameLocale, string>> };

/** How many names go in one request. */
export const TRANSLATE_BATCH = 60;

const LANGUAGE: Record<NameLocale, string> = {
  ms: "Bahasa Melayu (Malaysia)",
  zh: "Simplified Chinese",
  th: "Thai",
  id: "Bahasa Indonesia",
  vi: "Vietnamese",
};

/** The languages still empty for this name (in the order given). */
export const missingFor = (t: TranslateText, targets: readonly NameLocale[]): NameLocale[] =>
  t.en.trim() ? targets.filter((l) => !(t.have[l] ?? "").trim()) : [];

/** Only the names that have something to fill. */
export const needingWork = (texts: TranslateText[], targets: readonly NameLocale[]) => texts.filter((t) => missingFor(t, targets).length > 0);

/** Split into request-sized batches. */
export function batches<T>(list: T[], size = TRANSLATE_BATCH): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** Fixed instructions (cached by the API). */
export const TRANSLATE_SYSTEM = [
  "You translate menu names for cafes and restaurants in Southeast Asia (food, drinks, option groups like size or sugar level, and option choices).",
  "Write each name the way a local menu in that language would print it: short, natural, appetising. Not a word-by-word translation.",
  "Keep brand names, people's names and the café's own coined names as they are (you may transliterate into Thai or Chinese script if that is how locals would write it).",
  "Keep well-known local dish names local: for example 'Nasi Lemak', 'Kopi O', 'Teh Tarik', 'Roti Canai' stay as they are in Malay and Indonesian, and get the common local name in Chinese, Thai and Vietnamese.",
  "Keep numbers, sizes and units (e.g. '12oz', '2 pcs', '%').",
  "Chinese means Simplified Chinese as used in Malaysia and Singapore.",
  "Only fill the languages asked for each name. Never add notes or quotes.",
].join("\n");

/** The request text: a numbered JSON list of names and which languages to fill. */
export function translateRequest(texts: TranslateText[], targets: readonly NameLocale[]): string {
  const list = texts.map((t, i) => ({ n: i + 1, name: t.en.trim(), fill: missingFor(t, targets).map((l) => l) }));
  const langs = targets.map((l) => `${l} = ${LANGUAGE[l]}`).join(", ");
  return `Languages: ${langs}.\nTranslate each name into the languages in its "fill" list. Answer with every n.\n${JSON.stringify(list)}`;
}

/** JSON schema the model must answer with. */
export const TRANSLATE_SCHEMA = {
  type: "object",
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          n: { type: "integer" },
          ms: { type: "string" },
          zh: { type: "string" },
          th: { type: "string" },
          id: { type: "string" },
          vi: { type: "string" },
        },
        required: ["n"],
        additionalProperties: false,
      },
    },
  },
  required: ["items"],
  additionalProperties: false,
} as const;

const clean = (s: unknown, max: number): string =>
  typeof s === "string"
    ? s
        .replace(/[\u0000-\u001f]/g, " ")
        .trim()
        .replace(/^["'“”「」]+|["'“”「」]+$/g, "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, max)
    : "";

/**
 * Read the model's answer. Keeps only languages that were empty and asked for,
 * trims and caps each name at the box's length. Bad JSON → [].
 */
export function parseTranslations(text: string, texts: TranslateText[], targets: readonly NameLocale[]): Translated[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return [];
  }
  const items = (data as { items?: unknown })?.items;
  if (!Array.isArray(items)) return [];
  const out: Translated[] = [];
  for (const raw of items) {
    const r = raw as Record<string, unknown>;
    const n = typeof r?.n === "number" ? r.n : NaN;
    const src = Number.isInteger(n) ? texts[n - 1] : undefined;
    if (!src) continue;
    const names: Partial<Record<NameLocale, string>> = {};
    for (const l of missingFor(src, targets)) {
      const v = clean(r[l], src.max);
      if (v) names[l] = v;
    }
    if (Object.keys(names).length && !out.some((o) => o.key === src.key)) out.push({ key: src.key, names });
  }
  return out;
}

// ---------------------------------------------------------------- menu shapes

/** Anything with an English `name` and `name_xx` boxes (items, groups, choices, categories, and their drafts). */
type Named = { name: string } & Partial<Record<`name_${NameLocale}`, string>>;
type WithGroups = Named & { optionGroups: (Named & { choices: Named[] })[] };

const haveOf = (x: Named): Partial<Record<NameLocale, string>> => ({ ms: x.name_ms, zh: x.name_zh, th: x.name_th, id: x.name_id, vi: x.name_vi });
const text = (key: string, x: Named, max: number): TranslateText => ({ key, en: x.name, have: haveOf(x), max });

/** An item, its option groups and their choices → names to translate. Keys: `p`, `p:g0`, `p:g0:c1`. */
export function itemTexts(prefix: string, item: WithGroups, max = 80): TranslateText[] {
  return [
    text(prefix, item, max),
    ...item.optionGroups.flatMap((g, gi) => [text(`${prefix}:g${gi}`, g, max), ...g.choices.map((c, ci) => text(`${prefix}:g${gi}:c${ci}`, c, max))]),
  ];
}

export const fillNames = <T extends Named>(x: T, names: Partial<Record<NameLocale, string>> | undefined): T => {
  if (!names) return x;
  const out = { ...x } as T & Record<string, string>;
  for (const [l, v] of Object.entries(names)) if (v && !(out[`name_${l}`] ?? "").trim()) (out as Record<string, string>)[`name_${l}`] = v;
  return out;
};

/** Put translations back into an item (only into empty boxes). */
export function applyToItem<T extends WithGroups>(prefix: string, item: T, got: Translated[]): T {
  const by = new Map(got.map((g) => [g.key, g.names]));
  return {
    ...fillNames(item, by.get(prefix)),
    optionGroups: item.optionGroups.map((g, gi) => ({
      ...fillNames(g, by.get(`${prefix}:g${gi}`)),
      choices: g.choices.map((c, ci) => fillNames(c, by.get(`${prefix}:g${gi}:c${ci}`))),
    })),
  };
}

/** Same name typed on many items ("Size", "Large") → translate it once. */
export function dedupe(texts: TranslateText[], targets: readonly NameLocale[]): { unique: TranslateText[]; spread: (got: Translated[]) => Translated[] } {
  const groups = new Map<string, TranslateText[]>();
  for (const t of needingWork(texts, targets)) {
    const k = t.en.trim().toLowerCase();
    groups.set(k, [...(groups.get(k) ?? []), t]);
  }
  const unique = [...groups.entries()].map(([k, list]) => ({
    key: k,
    en: list[0].en,
    // Ask for a language if any copy still needs it.
    have: Object.fromEntries(targets.filter((l) => list.every((t) => (t.have[l] ?? "").trim())).map((l) => [l, "x"])),
    max: Math.min(...list.map((t) => t.max)),
  }));
  const spread = (got: Translated[]) =>
    got.flatMap((g) =>
      (groups.get(g.key) ?? []).flatMap((t) => {
        const names = Object.fromEntries(missingFor(t, targets).flatMap((l) => (g.names[l] ? [[l, g.names[l]!.slice(0, t.max)]] : [])));
        return Object.keys(names).length ? [{ key: t.key, names }] : [];
      }),
    );
  return { unique, spread };
}
