/**
 * Bulk menu upload: turn spreadsheet rows into validated items with a
 * per-row error list, so the owner sees a preview before anything is saved.
 */
import { CURRENCIES, toDecimalString, toMinor, type CurrencyCode } from "@/modules/money";
import { parseOptionsSpec, type OptionGroup, type RowIssue } from "./menu";

export const BULK_COLUMNS = ["category", "name", "name_ms", "name_zh", "price", "description", "options", "sold_out", "name_th", "name_id", "name_vi"] as const;
export const MAX_BULK_ROWS = 1000;

export type BulkItem = {
  category: string;
  name: string;
  name_ms: string;
  name_zh: string;
  name_th: string;
  name_id: string;
  name_vi: string;
  price: number;
  description: string;
  soldOut: boolean;
  optionGroups: OptionGroup[];
};

export type BulkRow = { line: number; item: BulkItem; errors: RowIssue[] };

export type BulkResult = { headerError: string | null; rows: BulkRow[] };

/**
 * Spreadsheet apps sometimes store 12.9 as "12.899999999999999". Snap values
 * within a millionth of a sen to 2 decimals; leave genuine 3-decimal prices
 * (e.g. "1.234") alone so they are reported as errors.
 */
export function normalizeSpreadsheetAmount(raw: string, currency: CurrencyCode = "MYR"): string {
  if (CURRENCIES[currency].minorDigits === 0) {
    // Rupiah / dong: a spreadsheet number like 25000 or 25000.0000001 → "25000".
    if (/^-?\d+\.\d+$/.test(raw) && !/^-?\d{1,3}\.\d{3}$/.test(raw)) {
      const n = Number(raw);
      return Math.abs(n - Math.round(n)) < 1e-6 ? String(Math.round(n)) : raw;
    }
    return raw;
  }
  if (!/^-?\d+\.\d{3,}$/.test(raw)) return raw;
  const n = Number(raw);
  const sen = Math.round(n * 100);
  return Math.abs(n * 100 - sen) < 1e-6 ? (sen / 100).toFixed(2) : raw;
}

const TRUE_WORDS = new Set(["yes", "y", "true", "1", "ya", "habis", "sold out", "售罄"]);

export function validateBulkRows(table: readonly (readonly unknown[])[], currency: CurrencyCode = "MYR"): BulkResult {
  const nonEmpty = table.filter((r) => r.some((c) => String(c ?? "").trim()));
  if (nonEmpty.length < 2) return { headerError: "noRows", rows: [] };
  const header = nonEmpty[0].map((h) => String(h ?? "").trim().toLowerCase().replace(/\s+/g, "_"));
  const col = (k: string) => header.indexOf(k);
  if (col("name") < 0 || col("price") < 0) return { headerError: "missingColumns", rows: [] };
  if (nonEmpty.length - 1 > MAX_BULK_ROWS) return { headerError: "tooManyRows", rows: [] };

  const seen = new Map<string, number>();
  const rows = nonEmpty.slice(1).map((r, i): BulkRow => {
    const get = (k: string) => (col(k) >= 0 ? String(r[col(k)] ?? "").trim() : "");
    const errors: RowIssue[] = [];
    const name = get("name");
    if (!name) errors.push({ code: "missingName" });
    if (name.length > 80) errors.push({ code: "nameTooLong" });
    let price = 0;
    const rawPrice = normalizeSpreadsheetAmount(get("price").replace(/^(rm|usd|\$|thb|฿|idr|rp\.?|vnd)\s*/i, "").replace(/\s*(₫|đ|vnd|บาท)$/i, ""), currency);
    try {
      price = toMinor(rawPrice, currency);
      if (price < 0) errors.push({ code: "priceNegative" });
    } catch {
      errors.push(rawPrice ? { code: "priceNotNumber", values: { value: rawPrice } } : { code: "missingPrice" });
    }
    const category = get("category") || "Main";
    if (category.length > 60) errors.push({ code: "categoryTooLong" });
    const description = get("description");
    if (description.length > 300) errors.push({ code: "descriptionTooLong" });
    const { groups, errors: optErrors } = parseOptionsSpec(get("options"), currency);
    errors.push(...optErrors);
    const key = `${category.toLowerCase()}|${name.toLowerCase()}`;
    if (name && seen.has(key)) errors.push({ code: "duplicateRow", values: { line: seen.get(key)! } });
    else if (name) seen.set(key, i + 2);
    return {
      line: i + 2,
      errors,
      item: {
        category,
        name,
        name_ms: get("name_ms"),
        name_zh: get("name_zh"),
        name_th: get("name_th"),
        name_id: get("name_id"),
        name_vi: get("name_vi"),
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

/**
 * Sample and template prices are written in RM. Other currencies get a rough
 * local price (one RM ≈ ฿7.5, Rp3,500, ₫5,500), rounded the way menus are priced there.
 */
export function localSamplePrice(sen: number, currency: CurrencyCode): number {
  if (currency === "THB") return Math.round((sen * 7.5) / 500) * 500; // nearest ฿5
  if (currency === "IDR") return Math.round((sen * 35) / 1000) * 1000; // nearest Rp1.000
  if (currency === "VND") return Math.round((sen * 55) / 1000) * 1000; // nearest ₫1.000
  return sen;
}

/** The download template with prices in the outlet's currency. */
export function templateRows(currency: CurrencyCode = "MYR"): string[][] {
  if (currency === "MYR" || currency === "USD") return TEMPLATE_ROWS;
  const pi = BULK_COLUMNS.indexOf("price"), oi = BULK_COLUMNS.indexOf("options");
  const conv = (raw: string) => toDecimalString(localSamplePrice(toMinor(raw), currency), currency).replace(/\.00$/, "");
  return TEMPLATE_ROWS.map((r, i) => {
    if (i === 0) return r;
    const out = [...r];
    out[pi] = conv(r[pi]);
    out[oi] = r[oi].replace(/=([0-9.]+)/g, (_, v: string) => `=${conv(v)}`);
    return out;
  });
}

export const TEMPLATE_ROWS: string[][] = [
  [...BULK_COLUMNS],
  ["Coffee", "Latte", "Latte", "拿铁", "9.90", "Our house latte", "Size*:Regular=0|Large=2;Milk:Oat milk=2|Almond milk=2", "", "ลาเต้", "Latte", "Latte"],
  ["Toast", "Kaya butter toast", "Roti bakar kaya mentega", "咖椰牛油面包", "6.50", "", "", "", "ขนมปังปิ้งสังขยาเนย", "Roti panggang srikaya mentega", "Bánh mì nướng kaya bơ"],
  ["Rice & noodles", "Nasi lemak ayam", "Nasi lemak ayam", "椰浆饭配鸡", "12.90", "", "Spicy*:Mild=0|Spicy=0;Add-on(2):Fried egg=1.50|Extra sambal=1", "", "นาซิเลอมักไก่", "Nasi lemak ayam", "Cơm nasi lemak gà"],
];
