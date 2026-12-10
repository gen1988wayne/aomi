"use server";
import { getLocale } from "next-intl/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { AI_DAILY_LIMIT, AI_DAILY_LIMIT_DEMO, AI_HISTORY, AI_MAX_QUESTION } from "@/config/ai";
import { portalFor } from "@/modules/accounts/portal-access";
import { cafeInfoText, type AiAction, type AiReply } from "@/modules/ai/assistant";
import { aiEnabled, askModel } from "@/modules/ai/server";
import type { PaymentMethod } from "@/modules/cashier/data";
import { FEATURES, readFeatures } from "@/modules/features/features";
import { isLocale } from "@/modules/i18n/config";
import { bpToPercent } from "@/modules/money";
import { loadSetupFacts } from "@/modules/setup/data";
import { setupDone, SETUP_STEPS } from "@/modules/setup/checklist";
import { getOutletContext } from "@/modules/tenancy/outlet";
import { saveFeatures, savePaymentMethods, saveTaxes } from "../app/o/[outletId]/settings/actions";
import { setSoldOut } from "../app/o/[outletId]/menu/actions";
import { sendAppFeedback } from "../app/voice-actions";
import en from "../../../messages/en.json";
import ms from "../../../messages/ms.json";
import zh from "../../../messages/zh.json";

export type AskResult = { ok: true; reply: AiReply; questionId: string; left: number } | { ok: false; error: "off" | "limit" | "invalid" | "failed" };

const askInput = z.object({
  question: z.string().trim().min(1).max(AI_MAX_QUESTION),
  screen: z.string().max(120).default(""),
  area: z.enum(["cafe", "portal"]),
  history: z
    .array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().max(4000) }))
    .max(40)
    .default([]),
});

/** Built-in payment method names in every language (what the owner might type). */
const BUILTIN_METHODS = ["cash", "card", "tng", "grab", "duitnow"] as const;
const methodNames = (id: string): string[] => [en, ms, zh].map((m) => (m.cashier.methods as Record<string, string>)[id]).filter(Boolean);
const methodLabel = (m: PaymentMethod) => (m.custom ? (m.name ?? m.id) : (methodNames(m.id)[0] ?? m.id));

/** Ask AOMI AI. Every question counts toward the business's daily limit. */
export async function askAomiAi(outletId: string, raw: z.input<typeof askInput>): Promise<AskResult> {
  if (!aiEnabled()) return { ok: false, error: "off" };
  const p = askInput.safeParse(raw);
  if (!p.success) return { ok: false, error: "invalid" };
  const ctx = await getOutletContext(outletId);
  const admin = createAdminClient();
  if (!admin) return { ok: false, error: "failed" };
  const limit = ctx.business.isDemo ? AI_DAILY_LIMIT_DEMO : AI_DAILY_LIMIT;
  const { data: taken } = await admin.rpc("ai_take_question", {
    p_outlet: outletId,
    p_user: ctx.userId,
    p_question: p.data.question,
    p_screen: p.data.screen,
    p_limit: limit,
  });
  const t = taken as { ok: boolean; id?: string; used?: number; error?: string } | null;
  if (!t?.ok || !t.id) return { ok: false, error: t?.error === "limit" ? "limit" : "failed" };

  const db = (await createClient())!;
  const [o, menu, tables, facts, portal] = await Promise.all([
    db.from("outlets").select("currency, sst_bp, service_charge_bp, cash_rounding, payment_methods, features").eq("id", outletId).single(),
    db.from("menu_items").select("name, sold_out").eq("outlet_id", outletId).order("name").limit(200),
    db.from("dining_tables").select("id", { count: "exact", head: true }).eq("outlet_id", outletId),
    loadSetupFacts(outletId),
    portalFor(ctx.business.id),
  ]);
  if (!o.data) return { ok: false, error: "failed" };
  const done = setupDone(facts, false);
  const info = cafeInfoText({
    businessName: ctx.business.name,
    outletName: ctx.outlet.name,
    isDemo: ctx.business.isDemo,
    role: ctx.role,
    area: p.data.area,
    portalOpen: !!portal,
    screen: p.data.screen,
    currency: o.data.currency,
    features: readFeatures(o.data.features),
    sstPercent: bpToPercent(o.data.sst_bp),
    servicePercent: bpToPercent(o.data.service_charge_bp),
    cashRounding: o.data.cash_rounding,
    methods: ((o.data.payment_methods ?? []) as PaymentMethod[]).map((m) => ({ name: methodLabel(m), on: m.on })),
    tables: tables.count ?? 0,
    menu: (menu.data ?? []).map((m) => ({ name: m.name as string, soldOut: !!m.sold_out })),
    setup: SETUP_STEPS.map((s) => ({ step: s.id, done: s.id === "printer" ? null : done[s.id] })),
  });
  const locale = await getLocale();
  try {
    const answer = await askModel(isLocale(locale) ? locale : "en", p.data.history.slice(-AI_HISTORY), info, p.data.question);
    const reply: AiReply | null =
      answer === "refused" ? { reply: "", links: [], action: null, handoff: true } : answer;
    if (!reply) return { ok: false, error: "failed" };
    if (reply.handoff) await admin.from("ai_questions").update({ handoff: true }).eq("id", t.id);
    return { ok: true, reply, questionId: t.id, left: Math.max(0, limit - (t.used ?? 0)) };
  } catch (e) {
    console.error("AOMI AI failed", e instanceof Error ? e.message : e);
    return { ok: false, error: "failed" };
  }
}

const actionInput = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("feature"), feature: z.enum(FEATURES), on: z.boolean() }),
  z.object({ kind: z.literal("taxes"), sst: z.string().nullable(), service: z.string().nullable(), rounding: z.boolean().nullable() }),
  z.object({ kind: z.literal("methodOnOff"), method: z.string().trim().min(1).max(30), on: z.boolean() }),
  z.object({ kind: z.literal("addMethod"), method: z.string().trim().min(1).max(30) }),
  z.object({ kind: z.literal("soldOut"), item: z.string().trim().min(1).max(80), on: z.boolean() }),
]);

export type RunResult = { ok: true } | { ok: false; error: "portal" | "notAllowed" | "notFound" | "many" | "exists" | "invalid" | "failed" };

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Do what AOMI AI prepared, after the owner tapped "Yes". Goes through the
 * normal settings actions, so the same permissions apply (portal settings
 * need the Backend Portal open).
 */
export async function runAiAction(outletId: string, raw: AiAction): Promise<RunResult> {
  const p = actionInput.safeParse(raw);
  if (!p.success) return { ok: false, error: "invalid" };
  const a = p.data;
  const ctx = await getOutletContext(outletId);
  const needsPortal = a.kind !== "soldOut";
  if (needsPortal && !(await portalFor(ctx.business.id))) return { ok: false, error: "portal" };
  const db = (await createClient())!;
  const fail = (r: { ok: boolean; error?: string }): RunResult =>
    r.ok ? { ok: true } : { ok: false, error: r.error === "notAllowed" ? "notAllowed" : r.error === "percent" || r.error === "invalid" ? "invalid" : "failed" };

  if (a.kind === "soldOut") {
    const { data: items } = await db.from("menu_items").select("id, name, name_ms, name_zh, name_th, name_id, name_vi").eq("outlet_id", outletId).limit(500);
    const all = items ?? [];
    let hits = all.filter((i) => [i.name, i.name_ms, i.name_zh, i.name_th, i.name_id, i.name_vi].some((n) => n && same(n, a.item)));
    if (!hits.length) hits = all.filter((i) => [i.name, i.name_ms, i.name_zh, i.name_th, i.name_id, i.name_vi].some((n) => n && n.toLowerCase().includes(a.item.toLowerCase())));
    if (!hits.length) return { ok: false, error: "notFound" };
    if (hits.length > 1) return { ok: false, error: "many" };
    return fail(await setSoldOut(outletId, hits[0].id, a.on));
  }

  const { data: o } = await db.from("outlets").select("sst_bp, service_charge_bp, cash_rounding, payment_methods, features").eq("id", outletId).single();
  if (!o) return { ok: false, error: "failed" };
  if (a.kind === "feature") return fail(await saveFeatures(outletId, { ...readFeatures(o.features), [a.feature]: a.on }));
  if (a.kind === "taxes") {
    return fail(
      await saveTaxes(outletId, {
        sst: a.sst ?? bpToPercent(o.sst_bp),
        service: a.service ?? bpToPercent(o.service_charge_bp),
        cashRounding: a.rounding ?? o.cash_rounding,
      }),
    );
  }
  const methods = (o.payment_methods ?? []) as PaymentMethod[];
  const match = (m: PaymentMethod) => (m.custom ? same(m.name ?? "", a.method) : [m.id, ...methodNames(m.id)].some((n) => same(n, a.method)));
  if (a.kind === "methodOnOff") {
    const hit = methods.find(match);
    if (!hit) {
      // A built-in method the outlet hasn't listed yet.
      const builtin = BUILTIN_METHODS.find((id) => [id, ...methodNames(id)].some((n) => same(n, a.method)));
      if (!builtin) return { ok: false, error: "notFound" };
      return fail(await savePaymentMethods(outletId, [...methods, { id: builtin, on: a.on }]));
    }
    return fail(await savePaymentMethods(outletId, methods.map((m) => (m === hit ? { ...m, on: a.on } : m))));
  }
  if (methods.some(match) || BUILTIN_METHODS.some((id) => [id, ...methodNames(id)].some((n) => same(n, a.method)))) return { ok: false, error: "exists" };
  const slug = a.method.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "method";
  return fail(await savePaymentMethods(outletId, [...methods, { id: `c-${slug}-${Math.random().toString(36).slice(2, 6)}`, on: true, custom: true, name: a.method }]));
}

/** "Ask AOMI team": the question goes to the Tell AOMI inbox and is marked in AOMI AI's log. */
export async function askAomiTeam(outletId: string, questionId: string | null, question: string): Promise<{ ok: boolean }> {
  const ctx = await getOutletContext(outletId);
  const msg = z.string().trim().min(1).max(900).safeParse(question);
  if (!msg.success) return { ok: false };
  const r = await sendAppFeedback({ businessId: ctx.business.id, rating: null, message: `[AOMI AI] ${msg.data}`, page: "ai" });
  if (questionId && z.uuid().safeParse(questionId).success) {
    await createAdminClient()?.from("ai_questions").update({ handoff: true }).eq("id", questionId).eq("user_id", ctx.userId);
  }
  return { ok: r.ok };
}
