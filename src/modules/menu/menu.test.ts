import { describe, expect, it } from "vitest";
import {
  formatOptionsSpec,
  menuItemInputSchema,
  parseCSV,
  parseOptionsSpec,
  priceSelection,
  normalizeSpreadsheetAmount,
  sampleMenu,
  TEMPLATE_ROWS,
  toCSV,
  toggleChoice,
  validateBulkRows,
  type OptionGroup,
} from "./index";

const g = (name: string, required: boolean, maxPicks: number, choices: [string, number][]): OptionGroup => ({
  name,
  name_ms: "",
  name_zh: "",
  name_th: "",
  name_id: "",
  name_vi: "",
  required,
  maxPicks,
  choices: choices.map(([n, p]) => ({ name: n, name_ms: "", name_zh: "", name_th: "", name_id: "", name_vi: "", price: p })),
});
const SIZE = g("Size", true, 1, [["Regular", 0], ["Large", 200]]);
const ADDON = g("Add-on", false, 2, [["Egg", 150], ["Sambal", 100], ["Chicken", 400]]);

describe("priceSelection", () => {
  it("prices base + chosen options", () => {
    const r = priceSelection(990, [SIZE, ADDON], [[1], [0, 1]]);
    expect(r).toEqual({
      ok: true,
      unitPrice: 990 + 200 + 150 + 100,
      picked: [
        { group: "Size", choice: "Large", price: 200 },
        { group: "Add-on", choice: "Egg", price: 150 },
        { group: "Add-on", choice: "Sambal", price: 100 },
      ],
    });
  });
  it("requires required groups", () => {
    expect(priceSelection(990, [SIZE, ADDON], [[], []])).toEqual({ ok: false, issues: [{ group: 0, code: "required" }] });
  });
  it("optional groups may be empty or missing", () => {
    expect(priceSelection(990, [SIZE, ADDON], [[0]])).toMatchObject({ ok: true, unitPrice: 990 });
  });
  it("enforces max picks", () => {
    expect(priceSelection(990, [SIZE, ADDON], [[0], [0, 1, 2]])).toEqual({ ok: false, issues: [{ group: 1, code: "tooMany" }] });
    expect(priceSelection(990, [SIZE], [[0, 1]])).toEqual({ ok: false, issues: [{ group: 0, code: "tooMany" }] });
  });
  it("rejects tampered selections", () => {
    expect(priceSelection(990, [SIZE], [[5]])).toMatchObject({ ok: false });
    expect(priceSelection(990, [SIZE], [[-1]])).toMatchObject({ ok: false });
    expect(priceSelection(990, [ADDON], [[0, 0]])).toMatchObject({ ok: false });
    expect(priceSelection(990, [SIZE], [[0], [0]])).toMatchObject({ ok: false });
  });
  it("no groups = base price", () => {
    expect(priceSelection(450, [], [])).toEqual({ ok: true, unitPrice: 450, picked: [] });
  });
});

describe("toggleChoice", () => {
  it("single-pick switches, required single-pick can't be cleared", () => {
    let s = toggleChoice([SIZE], [[]], 0, 0);
    expect(s).toEqual([[0]]);
    s = toggleChoice([SIZE], s, 0, 1);
    expect(s).toEqual([[1]]);
    expect(toggleChoice([SIZE], s, 0, 1)).toEqual([[1]]);
  });
  it("multi-pick adds up to max and removes", () => {
    let s = toggleChoice([ADDON], [[]], 0, 0);
    s = toggleChoice([ADDON], s, 0, 2);
    expect(s).toEqual([[0, 2]]);
    expect(toggleChoice([ADDON], s, 0, 1)).toEqual([[0, 2]]);
    expect(toggleChoice([ADDON], s, 0, 0)).toEqual([[2]]);
  });
});

describe("options text format", () => {
  it("parses groups, required, max picks and prices in sen", () => {
    const { groups, errors } = parseOptionsSpec("Size*:Regular=0|Large=2;Add-on(2):Fried egg=1.50|Extra sambal=1");
    expect(errors).toEqual([]);
    expect(groups).toEqual([
      g("Size", true, 1, [["Regular", 0], ["Large", 200]]),
      g("Add-on", false, 2, [["Fried egg", 150], ["Extra sambal", 100]]),
    ]);
  });
  it("choices without price are free; empty spec is fine", () => {
    expect(parseOptionsSpec("Sugar:Less|Normal").groups[0].choices.map((c) => c.price)).toEqual([0, 0]);
    expect(parseOptionsSpec("  ")).toEqual({ groups: [], errors: [] });
  });
  it("reports errors", () => {
    expect(parseOptionsSpec("Size Regular").errors[0]).toEqual({ code: "optionFormat", values: { part: "Size Regular" } });
    expect(parseOptionsSpec("Size:Large=abc").errors[0]).toEqual({ code: "optionPrice", values: { group: "Size", value: "abc" } });
    expect(parseOptionsSpec("Size:=1").errors[0]).toEqual({ code: "optionNoChoices", values: { group: "Size" } });
    expect(parseOptionsSpec("Size:Large|large").errors[0]).toEqual({ code: "optionDuplicate", values: { group: "Size" } });
    expect(parseOptionsSpec("Size:A=1.234").errors[0].code).toBe("optionPrice");
  });
  it("round-trips", () => {
    const spec = "Size*:Regular=0|Large=2;Add-on(2):Fried egg=1.50|Extra sambal=1";
    expect(formatOptionsSpec(parseOptionsSpec(spec).groups)).toBe(spec);
  });
});

describe("bulk rows", () => {
  it("template is valid", () => {
    const r = validateBulkRows(TEMPLATE_ROWS);
    expect(r.headerError).toBeNull();
    expect(r.rows.every((x) => x.errors.length === 0)).toBe(true);
    expect(r.rows[0].item).toMatchObject({ category: "Coffee", name: "Latte", name_zh: "拿铁", price: 990 });
  });
  it("flags bad rows and keeps good ones", () => {
    const r = validateBulkRows([
      ["Name", "Price", "Category", "Sold out"],
      ["Latte", "RM 9.90", "", "yes"],
      ["", "5", "", ""],
      ["Mocha", "abc", "", ""],
      ["Latte", "9.90", "", ""],
      ["", "", "", ""],
    ]);
    expect(r.rows.map((x) => [x.line, x.errors])).toEqual([
      [2, []],
      [3, [{ code: "missingName" }]],
      [4, [{ code: "priceNotNumber", values: { value: "abc" } }]],
      [5, [{ code: "duplicateRow", values: { line: 2 } }]],
    ]);
    expect(r.rows[0].item).toMatchObject({ category: "Main", price: 990, soldOut: true });
  });
  it("needs name and price columns", () => {
    expect(validateBulkRows([["item", "cost"], ["a", "1"]]).headerError).toBe("missingColumns");
    expect(validateBulkRows([["name", "price"]]).headerError).toBe("noRows");
  });
  it("sample menu is valid and complete", () => {
    const items = sampleMenu();
    expect(items).toHaveLength(7);
    for (const it of items) expect(menuItemInputSchema.safeParse({ ...it, categoryId: null }).success).toBe(true);
  });
});

describe("spreadsheet numbers", () => {
  it("snaps float noise but keeps real 3-decimal values", () => {
    expect(normalizeSpreadsheetAmount("12.899999999999999")).toBe("12.90");
    expect(normalizeSpreadsheetAmount("9.9000000000000004")).toBe("9.90");
    expect(normalizeSpreadsheetAmount("1.234")).toBe("1.234");
    expect(normalizeSpreadsheetAmount("9.9")).toBe("9.9");
    expect(validateBulkRows([["name", "price"], ["Latte", "12.899999999999999"]]).rows[0].item.price).toBe(1290);
  });
});

describe("CSV", () => {
  it("parses quotes, commas, newlines, BOM and CRLF", () => {
    expect(parseCSV('﻿a,b\r\n"x, y","say ""hi"""\n"multi\nline",z')).toEqual([
      ["a", "b"],
      ["x, y", 'say "hi"'],
      ["multi\nline", "z"],
    ]);
  });
  it("round-trips the template", () => {
    expect(parseCSV(toCSV(TEMPLATE_ROWS))).toEqual(TEMPLATE_ROWS);
  });
});
