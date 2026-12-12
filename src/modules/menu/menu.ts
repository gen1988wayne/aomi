/**
 * Menu module: items, option groups, choice validation and pricing.
 * Shared by the owner menu editor, customer QR page and cashier.
 */
import { z } from "zod";
import { lineUnitPrice, toDecimalString, toMinor, type CurrencyCode, type Minor } from "@/modules/money";

export const MAX_GROUPS = 10;
export const MAX_CHOICES = 30;
export const MAX_PICKS = 20;

const name = z.string().trim().min(1).max(80);
const optName = z.string().trim().max(80).optional().default("");
const minor = z.number().int().min(0).max(100_000_00);

export const optionChoiceSchema = z.object({
  name,
  name_ms: optName,
  name_zh: optName,
  name_th: optName,
  name_id: optName,
  name_vi: optName,
  price: minor,
});
export const optionGroupSchema = z
  .object({
    name,
    name_ms: optName,
    name_zh: optName,
    name_th: optName,
    name_id: optName,
    name_vi: optName,
    required: z.boolean(),
    maxPicks: z.number().int().min(1).max(MAX_PICKS),
    choices: z.array(optionChoiceSchema).min(1).max(MAX_CHOICES),
  })
  .refine((g) => new Set(g.choices.map((c) => c.name.toLowerCase())).size === g.choices.length, {
    message: "duplicateChoice",
  });
export const optionGroupsSchema = z.array(optionGroupSchema).max(MAX_GROUPS);

export type OptionChoice = z.infer<typeof optionChoiceSchema>;
export type OptionGroup = z.infer<typeof optionGroupSchema>;

export const menuItemInputSchema = z.object({
  name,
  name_ms: optName,
  name_zh: optName,
  name_th: optName,
  name_id: optName,
  name_vi: optName,
  description: z.string().trim().max(300).optional().default(""),
  price: minor,
  categoryId: z.uuid().nullable(),
  soldOut: z.boolean().default(false),
  optionGroups: optionGroupsSchema.default([]),
  photoPath: z.string().max(300).nullable().default(null),
});
export type MenuItemInput = z.infer<typeof menuItemInputSchema>;

/** Indices of chosen choices, one array per option group. */
export type Selection = number[][];

export type SelectionIssue = { group: number; code: "required" | "tooMany" | "invalid" };

export type PricedSelection =
  | { ok: true; unitPrice: Minor; picked: { group: string; choice: string; price: Minor }[] }
  | { ok: false; issues: SelectionIssue[] };

/**
 * Check a customer's/cashier's picks against the item's groups and price the
 * line. The server must call this too: never trust a price from the browser.
 */
export function priceSelection(basePrice: Minor, groups: readonly OptionGroup[], selection: Selection): PricedSelection {
  const issues: SelectionIssue[] = [];
  const picked: { group: string; choice: string; price: Minor }[] = [];
  if (selection.length > groups.length) issues.push({ group: groups.length, code: "invalid" });
  groups.forEach((g, gi) => {
    const sel = selection[gi] ?? [];
    const unique = new Set(sel);
    if (unique.size !== sel.length || sel.some((ci) => !Number.isInteger(ci) || ci < 0 || ci >= g.choices.length)) {
      issues.push({ group: gi, code: "invalid" });
      return;
    }
    if (g.required && sel.length === 0) issues.push({ group: gi, code: "required" });
    if (sel.length > g.maxPicks) issues.push({ group: gi, code: "tooMany" });
    for (const ci of [...sel].sort((a, b) => a - b)) {
      picked.push({ group: g.name, choice: g.choices[ci].name, price: g.choices[ci].price });
    }
  });
  if (issues.length) return { ok: false, issues };
  return { ok: true, unitPrice: lineUnitPrice(basePrice, picked.map((p) => p.price)), picked };
}

/**
 * Toggle a choice the way the picker behaves: single-pick groups switch
 * choice, multi-pick groups add/remove up to maxPicks.
 */
export function toggleChoice(groups: readonly OptionGroup[], selection: Selection, gi: number, ci: number): Selection {
  const next = groups.map((_, i) => [...(selection[i] ?? [])]);
  const g = groups[gi];
  if (!g || ci < 0 || ci >= g.choices.length) return next;
  const cur = next[gi];
  if (cur.includes(ci)) {
    next[gi] = g.required && g.maxPicks === 1 ? cur : cur.filter((x) => x !== ci);
  } else if (g.maxPicks === 1) {
    next[gi] = [ci];
  } else if (cur.length < g.maxPicks) {
    next[gi] = [...cur, ci];
  }
  return next;
}

/**
 * Text format for options in spreadsheets:
 *   `Size*:Regular=0|Large=2;Add-on(2):Fried egg=1.50|Sambal=1`
 * `*` = required, `(n)` = max picks (default 1), groups separated by `;`.
 */
/** A problem found in imported data; `code` is a translation key under menu.bulk.rowErrors. */
export type RowIssue = { code: string; values?: Record<string, string | number> };

export function parseOptionsSpec(spec: string, currency: CurrencyCode = "MYR"): { groups: OptionGroup[]; errors: RowIssue[] } {
  const groups: OptionGroup[] = [];
  const errors: RowIssue[] = [];
  for (const raw of spec.split(";")) {
    const part = raw.trim();
    if (!part) continue;
    const m = /^([^:*()]+?)\s*(\*)?\s*(?:\((\d+)\))?\s*:\s*(.+)$/.exec(part);
    if (!m) {
      errors.push({ code: "optionFormat", values: { part } });
      continue;
    }
    const choices: OptionChoice[] = [];
    for (const c of m[4].split("|")) {
      const [n, p] = c.split("=");
      if (!n?.trim()) continue;
      let price = 0;
      if (p !== undefined && p.trim() !== "") {
        try {
          price = toMinor(p.trim(), currency);
        } catch {
          errors.push({ code: "optionPrice", values: { group: m[1].trim(), value: p.trim() } });
          continue;
        }
        if (price < 0) errors.push({ code: "optionPrice", values: { group: m[1].trim(), value: p.trim() } });
      }
      choices.push({ name: n.trim(), name_ms: "", name_zh: "", name_th: "", name_id: "", name_vi: "", price });
    }
    const group = { name: m[1].trim(), name_ms: "", name_zh: "", name_th: "", name_id: "", name_vi: "", required: !!m[2], maxPicks: Number(m[3] ?? 1), choices };
    const check = optionGroupSchema.safeParse(group);
    if (!check.success) {
      const msg = check.error.issues[0];
      const code = msg.message === "duplicateChoice" ? "optionDuplicate" : choices.length === 0 ? "optionNoChoices" : "optionInvalid";
      errors.push({ code, values: { group: group.name } });
      continue;
    }
    groups.push(check.data);
  }
  if (groups.length > MAX_GROUPS) errors.push({ code: "tooManyGroups", values: { max: MAX_GROUPS } });
  return { groups, errors };
}

/** Inverse of parseOptionsSpec, for exporting the menu back to a spreadsheet. */
export function formatOptionsSpec(groups: readonly OptionGroup[], currency: CurrencyCode = "MYR"): string {
  const price = (p: Minor) => toDecimalString(p, currency).replace(/\.00$/, "");
  return groups
    .map(
      (g) =>
        `${g.name}${g.required ? "*" : ""}${g.maxPicks > 1 ? `(${g.maxPicks})` : ""}:` +
        g.choices.map((c) => `${c.name}=${price(c.price)}`).join("|"),
    )
    .join(";");
}
