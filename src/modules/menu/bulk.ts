/**
 * Bulk menu upload: turn spreadsheet rows into validated items with a
 * per-row error list, so the owner sees a preview before anything is saved.
 */
import { toMinor } from "@/modules/money";
import { parseOptionsSpec, type OptionGroup } from "./menu";

export const BULK_COLUMNS = ["category", "name", "name_ms", "name_zh", "price", "description", "options", "sold_out"] as const;
export const MAX_BULK_ROWS = 1000;

export type BulkItem = {
  category: string;
  name: string;
  name_ms: string;
  name_zh: string;
  price: number;
  description: string;
  soldOut: boolean;
  optionGroups: OptionGroup[];
};

export type BulkRow = { line: number; item: BulkItem; errors: string[] };

export type BulkResult = { headerError: string | null; rows: BulkRow[] };

const TRUE_WORDS = new Set(["yes", "y", "true", "1", "ya", "habis", "sold out", "售罄"]);

export function validateBulkRows(table: readonly (readonly unknown[])[]): BulkResult {
  const nonEmpty = table.filter((r) => r.some((c) => String(c ?? "").trim()));
  if (nonEmpty.length < 2) return { headerError: "noRows", rows: [] };
  const header = nonEmpty[0].map((h) => String(h ?? "").trim().toLowerCase().replace(/\s+/g, "_"));
  const col = (k: string) => header.indexOf(k);
  if (col("name") < 0 || col("price") < 0) return { headerError: "missingColumns", rows: [] };
  if (nonEmpty.length - 1 > MAX_BULK_ROWS) return { headerError: "tooManyRows", rows: [] };

  const seen = new Map<string, number>();
  const rows = nonEmpty.slice(1).map((r, i): BulkRow => {
    const get = (k: string) => (col(k) >= 0 ? String(r[col(k)] ?? "").trim() : "");
    const errors: string[] = [];
    const name = get("name");
    if (!name) errors.push("Missing name");
    if (name.length > 80) errors.push("Name is longer than 80 characters");
    let price = 0;
    const rawPrice = get("price").replace(/^(rm|usd|\$)\s*/i, "");
    try {
      price = toMinor(rawPrice);
      if (price < 0) errors.push("Price cannot be negative");
    } catch {
      errors.push(rawPrice ? `Price "${rawPrice}" is not a number` : "Missing price");
    }
    const category = get("category") || "Main";
    if (category.length > 60) errors.push("Category is longer than 60 characters");
    const description = get("description");
    if (description.length > 300) errors.push("Description is longer than 300 characters");
    const { groups, errors: optErrors } = parseOptionsSpec(get("options"));
    errors.push(...optErrors);
    const key = `${category.toLowerCase()}|${name.toLowerCase()}`;
    if (name && seen.has(key)) errors.push(`Same item as row ${seen.get(key)}`);
    else if (name) seen.set(key, i + 2);
    return {
      line: i + 2,
      errors,
      item: {
        category,
        name,
        name_ms: get("name_ms"),
        name_zh: get("name_zh"),
        price,
        description,
        soldOut: TRUE_WORDS.has(get("sold_out").toLowerCase()),
        optionGroups: groups,
      },
    };
  });
  return { headerError: null, rows };
}

/** Minimal RFC 4180 CSV parser (quotes, escaped quotes, CRLF, BOM). */
export function parseCSV(text: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

const csvCell = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
export function toCSV(rows: readonly (readonly string[])[]): string {
  return rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export const TEMPLATE_ROWS: string[][] = [
  [...BULK_COLUMNS],
  ["Coffee", "Latte", "Latte", "拿铁", "9.90", "Our house latte", "Size*:Regular=0|Large=2;Milk:Oat milk=2|Almond milk=2", ""],
  ["Toast", "Kaya butter toast", "Roti bakar kaya mentega", "咖椰牛油面包", "6.50", "", "", ""],
  ["Rice & noodles", "Nasi lemak ayam", "Nasi lemak ayam", "椰浆饭配鸡", "12.90", "", "Spicy*:Mild=0|Spicy=0;Add-on(2):Fried egg=1.50|Extra sambal=1", ""],
];
