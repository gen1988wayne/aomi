"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { AI_DAILY_LIMIT, AI_DAILY_LIMIT_DEMO } from "@/config/ai";
import { applyToItem, batches, dedupe, itemTexts, type TranslateText, type Translated } from "@/modules/ai/translate";
import { aiEnabled, translateModel } from "@/modules/ai/server";
import { readCustomerLanguages } from "@/modules/features/features";
import { NAME_LOCALES, type NameLocale } from "@/modules/i18n/config";
import type { OptionGroup } from "@/modules/menu";
import { getOutletContext } from "@/modules/tenancy/outlet";
import { can } from "@/modules/tenancy/roles";

export type TranslateError = "off" | "limit" | "notAllowed" | "invalid" | "nothing" | "failed";
export type TranslateResult = { ok: true; items: Translated[]; count: number } | { ok: false; error: TranslateError };

const textsInput = z
  .array(
    z.object({
      key: z.string().min(1).max(120),
      en: z.string().max(80),
      have: z.record(z.string(), z.string().max(80)).default({}),
      max: z.number().int().min(1).max(80),
    }),
  )
  .min(1)
  .max(400);

type Setup = { outletId: string; userId: string; limit: number; targets: NameLocale[] };

type Ctx = Awaited<ReturnType<typeof getOutletContext>>;

/** Into which languages (the ones customers can pick; all if only English is offered). Callers check menu.edit first. */
async function setup(outletId: string, ctx: Ctx): Promise<Setup | TranslateError> {
  if (!aiEnabled()) return "off";
  const db = (await createClient())!;
  const { data: o } = await db.from("outlets").select("features").eq("id", outletId).single();
  const offered = readCustomerLanguages(o?.features);
  const targets = NAME_LOCALES.filter((l) => offered.locales.includes(l));
  return { outletId, userId: ctx.userId, limit: ctx.business.isDemo ? AI_DAILY_LIMIT_DEMO : AI_DAILY_LIMIT, targets: targets.length ? targets : [...NAME_LOCALES] };
}

/** Each request to the model counts as one AOMI AI question (same daily limit). */
async function translateAll(s: Setup, texts: TranslateText[]): Promise<Translated[] | TranslateError> {
  const { unique, spread } = dedupe(texts, s.targets);
  if (!unique.length) return "nothing";
  const admin = createAdminClient();
  if (!admin) return "failed";
  const out: Translated[] = [];
  for (const batch of batches(unique)) {
    const { data } = await admin.rpc("ai_take_question", {
      p_outlet: s.outletId,
      p_user: s.userId,
      p_question: `✨ Translate ${batch.length}: ${batch.slice(0, 5).map((t) => t.en).join(", ")}`.slice(0, 1000),
      p_screen: "menu-translate",
      p_limit: s.limit,
    });
    const taken = data as { ok: boolean; error?: string } | null;
    if (!taken?.ok) {
      if (out.length) break; // keep what is done
      return taken?.error === "limit" ? "limit" : "failed";
    }
    try {
      out.push(...spread(await translateModel(batch, s.targets)));
    } catch (e) {
      console.error("AOMI AI translate failed", e instanceof Error ? e.message : e);
      if (!out.length) return "failed";
      break;
    }
  }
  return out;
}

const countNames = (items: Translated[]) => items.reduce((n, t) => n + Object.keys(t.names).length, 0);

/** Translate names from an open form (item sheet, categories). Nothing is saved: the owner checks and saves. */
export async function translateNames(outletId: string, raw: z.input<typeof textsInput>): Promise<TranslateResult> {
  const ctx = await getOutletContext(outletId);
  if (!can(ctx.role, "menu.edit")) return { ok: false, error: "notAllowed" };
  const p = textsInput.safeParse(raw);
  if (!p.success) return { ok: false, error: "invalid" };
  const s = await setup(outletId, ctx);
  if (typeof s === "string") return { ok: false, error: s };
  const got = await translateAll(s, p.data);
  if (typeof got === "string") return { ok: false, error: got };
  return { ok: true, items: got, count: countNames(got) };
}

type Row = { id: string; name: string } & Record<`name_${NameLocale}`, string>;

/** Fill every empty name in the whole menu (items, options, categories) and save. Typed names are never changed. */
export async function translateMenu(outletId: string): Promise<TranslateResult> {
  const ctx = await getOutletContext(outletId);
  if (!can(ctx.role, "menu.edit")) return { ok: false, error: "notAllowed" };
  const s = await setup(outletId, ctx);
  if (typeof s === "string") return { ok: false, error: s };
  const db = (await createClient())!;
  const cols = "id, name, name_ms, name_zh, name_th, name_id, name_vi";
  const [items, cats] = await Promise.all([
    db.from("menu_items").select(`${cols}, option_groups`).eq("outlet_id", outletId),
    db.from("menu_categories").select(cols).eq("outlet_id", outletId),
  ]);
  if (items.error || cats.error) return { ok: false, error: "failed" };
  const itemRows = (items.data ?? []).map((r) => ({ ...(r as unknown as Row), optionGroups: (r.option_groups ?? []) as OptionGroup[] }));
  const catRows = (cats.data ?? []) as unknown as Row[];
  const texts = [
    ...catRows.map((c) => ({ key: `c:${c.id}`, en: c.name, have: { ms: c.name_ms, zh: c.name_zh, th: c.name_th, id: c.name_id, vi: c.name_vi }, max: 60 })),
    ...itemRows.flatMap((i) => itemTexts(`i:${i.id}`, i)),
  ];
  const got = await translateAll(s, texts);
  if (typeof got === "string") return { ok: false, error: got };

  const by = new Map(got.map((g) => [g.key, g.names]));
  const pick = (names: Partial<Record<NameLocale, string>>, cur: Row) =>
    Object.fromEntries(Object.entries(names).filter(([l]) => !(cur[`name_${l as NameLocale}`] ?? "").trim()).map(([l, v]) => [`name_${l}`, v]));
  let saved = 0;
  for (const c of catRows) {
    const names = by.get(`c:${c.id}`);
    if (!names) continue;
    const row = pick(names, c);
    if (!Object.keys(row).length) continue;
    const { error } = await db.from("menu_categories").update(row).eq("id", c.id).eq("outlet_id", outletId);
    if (!error) saved += Object.keys(row).length;
  }
  for (const i of itemRows) {
    const prefix = `i:${i.id}`;
    const mine = got.filter((g) => g.key === prefix || g.key.startsWith(`${prefix}:`));
    if (!mine.length) continue;
    const next = applyToItem(prefix, i, mine);
    const row = { ...pick(by.get(prefix) ?? {}, i), option_groups: next.optionGroups };
    const { error } = await db.from("menu_items").update(row).eq("id", i.id).eq("outlet_id", outletId);
    if (!error) saved += countNames(mine);
  }
  revalidatePath(`/app/o/${outletId}/menu`);
  revalidatePath(`/portal/o/${outletId}/menu`);
  return { ok: true, items: [], count: saved };
}
