import { describe, expect, it } from "vitest";
import { applyToItem, batches, dedupe, itemTexts, missingFor, needingWork, parseTranslations, translateRequest, type TranslateText } from "./translate";

const latte: TranslateText = { key: "i1", en: "Iced Latte", have: { zh: "冰拿铁" }, max: 80 };
const size: TranslateText = { key: "i1.g0", en: "Size", have: {}, max: 80 };
const blank: TranslateText = { key: "x", en: "  ", have: {}, max: 80 };
const all = ["ms", "zh", "th", "id", "vi"] as const;

describe("menu translate", () => {
  it("only asks for empty languages, never for a blank English name", () => {
    expect(missingFor(latte, all)).toEqual(["ms", "th", "id", "vi"]);
    expect(missingFor(latte, ["zh"])).toEqual([]);
    expect(missingFor(blank, all)).toEqual([]);
    expect(needingWork([latte, size, blank], ["zh"]).map((t) => t.key)).toEqual(["i1.g0"]);
  });

  it("numbers the names and lists what to fill", () => {
    const req = translateRequest([latte, size], ["ms", "zh"]);
    expect(req).toContain('{"n":1,"name":"Iced Latte","fill":["ms"]}');
    expect(req).toContain('{"n":2,"name":"Size","fill":["ms","zh"]}');
  });

  it("keeps only empty, asked-for languages and cleans the text", () => {
    const answer = JSON.stringify({
      items: [
        { n: 1, ms: ' "Latte Ais" ', zh: "不应覆盖", th: "ลาเต้เย็น\n" },
        { n: 2, ms: "Saiz", zh: "", vi: "Cỡ" },
        { n: 9, ms: "nobody" },
        { n: 1, ms: "duplicate" },
      ],
    });
    expect(parseTranslations(answer, [latte, size], ["ms", "zh", "th"])).toEqual([
      { key: "i1", names: { ms: "Latte Ais", th: "ลาเต้เย็น" } },
      { key: "i1.g0", names: { ms: "Saiz" } },
    ]);
  });

  it("caps names at the box length and ignores bad answers", () => {
    const short = { ...size, max: 4 };
    expect(parseTranslations('{"items":[{"n":1,"ms":"Saiz besar"}]}', [short], ["ms"])).toEqual([{ key: "i1.g0", names: { ms: "Saiz" } }]);
    expect(parseTranslations("not json", [size], ["ms"])).toEqual([]);
    expect(parseTranslations('{"items":"no"}', [size], ["ms"])).toEqual([]);
  });

  it("splits long lists into batches", () => {
    expect(batches([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(batches([], 2)).toEqual([]);
  });
});

describe("menu translate on items", () => {
  const item = {
    name: "Latte",
    name_ms: "",
    name_zh: "拿铁",
    optionGroups: [{ name: "Size", name_ms: "", choices: [{ name: "Large", name_ms: "Besar" }] }],
  };
  it("lists the item, its groups and choices", () => {
    expect(itemTexts("i1", item).map((t) => [t.key, t.en])).toEqual([
      ["i1", "Latte"],
      ["i1:g0", "Size"],
      ["i1:g0:c0", "Large"],
    ]);
  });
  it("fills only empty boxes", () => {
    const out = applyToItem("i1", item, [
      { key: "i1", names: { ms: "Latte", zh: "X" } },
      { key: "i1:g0", names: { ms: "Saiz" } },
      { key: "i1:g0:c0", names: { ms: "Y", th: "ใหญ่" } },
    ]);
    expect(out.name_ms).toBe("Latte");
    expect(out.name_zh).toBe("拿铁");
    expect(out.optionGroups[0].name_ms).toBe("Saiz");
    expect(out.optionGroups[0].choices[0]).toMatchObject({ name_ms: "Besar", name_th: "ใหญ่" });
  });
  it("translates a repeated name once and spreads it", () => {
    const a: TranslateText = { key: "a", en: "Size", have: { ms: "Saiz" }, max: 80 };
    const b: TranslateText = { key: "b", en: "size ", have: {}, max: 80 };
    const { unique, spread } = dedupe([a, b], ["ms", "zh"]);
    expect(unique).toHaveLength(1);
    expect(missingFor(unique[0], ["ms", "zh"])).toEqual(["ms", "zh"]);
    expect(spread([{ key: unique[0].key, names: { ms: "Saiz", zh: "尺寸" } }])).toEqual([
      { key: "a", names: { zh: "尺寸" } },
      { key: "b", names: { ms: "Saiz", zh: "尺寸" } },
    ]);
  });
});
