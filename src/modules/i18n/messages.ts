import type { Locale } from "./config";
import type EN from "../../../messages/en.json";

export type Messages = typeof EN;
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

/** Missing keys (e.g. legal pages in Thai) fall back to English. Arrays are replaced whole. */
export function mergeMessages(base: Obj, over: Obj): Obj {
  const out: Obj = { ...base };
  for (const [k, v] of Object.entries(over)) {
    const b = base[k];
    out[k] = isObj(v) && isObj(b) ? mergeMessages(b, v) : v;
  }
  return out;
}

const cache = new Map<Locale, Messages>();

/** A language's messages with English filling the gaps. */
export async function withFallback(locale: Locale): Promise<Messages> {
  const hit = cache.get(locale);
  if (hit) return hit;
  const en = (await import("../../../messages/en.json")).default as Messages;
  const msgs = locale === "en" ? en : (mergeMessages(en, (await import(`../../../messages/${locale}.json`)).default as Obj) as Messages);
  cache.set(locale, msgs);
  return msgs;
}
