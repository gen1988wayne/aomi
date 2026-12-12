import { describe, expect, it } from "vitest";
import { detectLocale, negotiateLocale, pickLocalized } from "./config";
import { mergeMessages } from "./messages";
import { parse } from "@formatjs/icu-messageformat-parser";
import en from "../../../messages/en.json";
import ms from "../../../messages/ms.json";
import zh from "../../../messages/zh.json";
import th from "../../../messages/th.json";
import id from "../../../messages/id.json";
import vi from "../../../messages/vi.json";

function keys(obj: object, prefix = ""): string[] {
  return Object.entries(obj).flatMap(([k, v]) =>
    v && typeof v === "object" ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`],
  );
}

describe("translations", () => {
  it("Malay and Chinese have exactly the English keys", () => {
    const base = keys(en).sort();
    expect(keys(ms).sort()).toEqual(base);
    expect(keys(zh).sort()).toEqual(base);
  });
  it("Thai, Indonesian and Vietnamese only use English keys (missing ones fall back to English)", () => {
    const base = new Set(keys(en));
    for (const [name, file] of Object.entries({ th, id, vi })) {
      const extra = keys(file).filter((k) => !base.has(k));
      expect(extra, name).toEqual([]);
    }
  });
  it("translations keep every {placeholder} of the English text", () => {
    const get = (o: object, k: string) => k.split(".").reduce<unknown>((x, p) => (x as Record<string, unknown>)?.[p], o);
    // Argument names in an ICU message (parsing also catches broken plural / select syntax).
    type El = { type: number; value?: string; options?: Record<string, { value: El[] }>; children?: El[] };
    const walk = (els: El[], out: Set<string>) => {
      for (const e of els) {
        if (e.type !== 0 && e.type !== 7 && e.type !== 8 && e.value) out.add(e.value);
        for (const o of Object.values(e.options ?? {})) walk(o.value, out);
        if (e.children) walk(e.children, out);
      }
      return out;
    };
    const vars = (v: unknown) => (typeof v === "string" ? [...walk(parse(v, { ignoreTag: true }) as El[], new Set())].sort() : []);
    for (const [name, file] of Object.entries({ ms, zh, th, id, vi })) {
      for (const k of keys(file)) {
        const v = get(file, k);
        if (typeof v !== "string") continue;
        expect(vars(v), `${name}: ${k}`).toEqual(vars(get(en, k)));
      }
    }
  });
  it("no empty strings", () => {
    for (const file of [en, ms, zh, th, id, vi]) {
      for (const k of keys(file)) {
        const v = k.split(".").reduce<unknown>((o, p) => (o as Record<string, unknown>)[p], file);
        expect(v, k).not.toBe("");
      }
    }
  });
});

describe("locale helpers", () => {
  it("negotiates from Accept-Language", () => {
    expect(negotiateLocale("zh-CN,zh;q=0.9,en;q=0.8")).toBe("zh");
    expect(negotiateLocale("ms-MY")).toBe("ms");
    expect(negotiateLocale("fr-FR,en;q=0.5")).toBe("en");
    expect(negotiateLocale("fr")).toBe("en");
    expect(negotiateLocale(null)).toBe("en");
  });
  it("first visit: browser language first, then the country, then English", () => {
    expect(detectLocale("en-US,en;q=0.9", "TH")).toBe("th");
    expect(detectLocale("en-US", "ID")).toBe("id");
    expect(detectLocale("en-GB", "VN")).toBe("vi");
    expect(detectLocale("zh-CN,zh;q=0.9", "TH")).toBe("zh"); // Chinese tourist in Bangkok
    expect(detectLocale("th-TH", "MY")).toBe("th");
    expect(detectLocale("en-US", "MY")).toBe("en");
    expect(detectLocale("fr-FR", "FR")).toBe(null);
    expect(detectLocale("en-US", "TH", ["en", "ms", "zh"])).toBe("en"); // café hasn't switched Thai on
    expect(detectLocale(null, "ID", ["en", "ms"])).toBe(null);
  });
  it("merges a partial translation over English", () => {
    expect(mergeMessages({ a: "A", b: { c: "C", d: "D" }, l: ["x"] }, { b: { c: "ค" } })).toEqual({ a: "A", b: { c: "ค", d: "D" }, l: ["x"] });
  });
  it("Indonesian menu names fall back to Malay, then English", () => {
    expect(pickLocalized({ name: "Iced tea", name_ms: "Teh ais", name_id: "" }, "name", "id")).toBe("Teh ais");
    expect(pickLocalized({ name: "Iced tea", name_ms: "Teh ais", name_id: "Es teh" }, "name", "id")).toBe("Es teh");
    expect(pickLocalized({ name: "Iced tea", name_ms: "Teh ais" }, "name", "th")).toBe("Iced tea");
    expect(pickLocalized({ name: "Iced tea", name_th: "ชาเย็น" }, "name", "th")).toBe("ชาเย็น");
  });
  it("picks translated menu names with English fallback", () => {
    const item = { name: "Latte", name_ms: "", name_zh: "拿铁" };
    expect(pickLocalized(item, "name", "zh")).toBe("拿铁");
    expect(pickLocalized(item, "name", "ms")).toBe("Latte");
    expect(pickLocalized(item, "name", "en")).toBe("Latte");
  });
});
