import { describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import ms from "../../../messages/ms.json";
import zh from "../../../messages/zh.json";
import { HELP_TOPICS } from "@/modules/help/topics";
import { AI_REPLY_SCHEMA, buildSystemPrompt, cafeInfoText, parseAiReply } from "./assistant";
import { AI_TARGETS } from "./targets";

const reply = (o: Record<string, unknown>) =>
  JSON.stringify({ reply: "Go to Taxes.", links: [], handoff: false, action: { kind: "none", feature: null, on: null, sst: null, service: null, rounding: null, method: null, item: null, summary: "" }, ...o });
const act = (a: Record<string, unknown>) => ({ kind: "none", feature: null, on: null, sst: null, service: null, rounding: null, method: null, item: null, summary: "Do it", ...a });

describe("parseAiReply", () => {
  it("keeps known links only, max 3, no duplicates", () => {
    const r = parseAiReply(reply({ links: ["settings:taxes", "nope", "settings:taxes", "help:printer", "tab:menu", "tab:cashier"] }));
    expect(r?.links).toEqual(["settings:taxes", "help:printer", "tab:menu"]);
    expect(r?.action).toBeNull();
  });
  it("rejects broken JSON or an empty reply", () => {
    expect(parseAiReply("not json")).toBeNull();
    expect(parseAiReply(reply({ reply: "  " }))).toBeNull();
  });
  it("accepts complete actions", () => {
    expect(parseAiReply(reply({ action: act({ kind: "feature", feature: "shifts", on: true }) }))?.action).toEqual({ kind: "feature", feature: "shifts", on: true, summary: "Do it" });
    expect(parseAiReply(reply({ action: act({ kind: "taxes", service: "10%" }) }))?.action).toEqual({ kind: "taxes", sst: null, service: "10", rounding: null, summary: "Do it" });
    expect(parseAiReply(reply({ action: act({ kind: "soldOut", item: "Latte", on: true }) }))?.action).toMatchObject({ kind: "soldOut", item: "Latte", on: true });
    expect(parseAiReply(reply({ action: act({ kind: "addMethod", method: "ShopeePay" }) }))?.action).toMatchObject({ kind: "addMethod", method: "ShopeePay" });
  });
  it("drops incomplete or odd actions", () => {
    expect(parseAiReply(reply({ action: act({ kind: "feature", feature: "rocket", on: true }) }))?.action).toBeNull();
    expect(parseAiReply(reply({ action: act({ kind: "feature", feature: "shifts" }) }))?.action).toBeNull();
    expect(parseAiReply(reply({ action: act({ kind: "taxes", sst: "abc" }) }))?.action).toBeNull();
    expect(parseAiReply(reply({ action: act({ kind: "taxes" }) }))?.action).toBeNull();
    expect(parseAiReply(reply({ action: act({ kind: "soldOut", item: "Latte", on: true, summary: "" }) }))?.action).toBeNull();
  });
});

describe("knowledge", () => {
  it("has every help topic and place, in each language", () => {
    for (const m of [en, ms, zh]) {
      const p = buildSystemPrompt(m as unknown as Record<string, unknown>, "x");
      for (const h of HELP_TOPICS) expect(p).toContain(`(help:${h.id})`);
      for (const t of AI_TARGETS.filter((x) => x.kind !== "help")) expect(p).toContain(`- ${t.id} — `);
      expect(p).not.toContain(" — : ");
    }
  });
  it("every place has a label in every language", () => {
    const get = (m: unknown, path: string) => path.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], m);
    for (const m of [en, ms, zh]) for (const t of AI_TARGETS) expect(typeof get(m, `${t.label.ns}.${t.label.key}`), t.id).toBe("string");
  });
  it("the schema lists every place id", () => {
    expect(AI_REPLY_SCHEMA.properties.links.items.enum).toHaveLength(AI_TARGETS.length);
  });
  it("café info marks unfinished steps and sold-out items", () => {
    const s = cafeInfoText({
      businessName: "Heiya", outletName: "Main", isDemo: false, role: "owner", area: "cafe", portalOpen: false, screen: "cashier", currency: "MYR",
      features: { shifts: true, members: false }, sstPercent: "6", servicePercent: "10", cashRounding: true,
      methods: [{ name: "Cash", on: true }], tables: 5, menu: [{ name: "Latte", soldOut: true }], setup: [{ step: "menu", done: true }, { step: "taxes", done: false }],
    });
    expect(s).toContain("Latte (sold out)");
    expect(s).toContain("taxes NOT done");
    expect(s).toContain("members off");
    expect(s).toContain("is not open");
  });
});
