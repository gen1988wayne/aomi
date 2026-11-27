import { describe, expect, it } from "vitest";
import { negotiateLocale, pickLocalized } from "./config";
import en from "../../../messages/en.json";
import ms from "../../../messages/ms.json";
import zh from "../../../messages/zh.json";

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
  it("no empty strings", () => {
    for (const file of [en, ms, zh]) {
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
  it("picks translated menu names with English fallback", () => {
    const item = { name: "Latte", name_ms: "", name_zh: "拿铁" };
    expect(pickLocalized(item, "name", "zh")).toBe("拿铁");
    expect(pickLocalized(item, "name", "ms")).toBe("Latte");
    expect(pickLocalized(item, "name", "en")).toBe("Latte");
  });
});
