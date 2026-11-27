/**
 * Split-bill and void logic on order lines. Pure functions: persistence lives
 * elsewhere; these define what "split" and "void" mean for the numbers.
 */
import type { PricedLine } from "./money";

export type BillLine = PricedLine & {
  /** Stable key of the order line (e.g. `${orderId}:${lineIndex}`). */
  key: string;
};

export type SplitResult<L extends BillLine> = {
  /** Lines this customer pays for now. */
  taken: L[];
  /** Lines that stay on the table's bill. */
  remaining: L[];
};

/**
 * Take `picks[key]` units of each line for one customer. Each pick must be a
 * whole number between 0 and that line's quantity.
 */
export function splitLines<L extends BillLine>(
  lines: readonly L[],
  picks: Readonly<Record<string, number>>,
): SplitResult<L> {
  const known = new Set(lines.map((l) => l.key));
  for (const k of Object.keys(picks)) {
    if (!known.has(k)) throw new RangeError(`Unknown bill line "${k}"`);
  }
  const taken: L[] = [];
  const remaining: L[] = [];
  for (const line of lines) {
    const n = picks[line.key] ?? 0;
    if (!Number.isInteger(n) || n < 0 || n > line.qty) {
      throw new RangeError(`Cannot take ${n} of "${line.key}" (has ${line.qty})`);
    }
    if (n > 0) taken.push({ ...line, qty: n });
    if (line.qty - n > 0) remaining.push({ ...line, qty: line.qty - n });
  }
  if (taken.length === 0) throw new RangeError("Pick at least one item to split");
  return { taken, remaining };
}

/**
 * Put lines back on a bill (voiding a split payment). Quantities for the same
 * key are added together; lines keep the order of `bill`, new keys go last.
 */
export function returnLines<L extends BillLine>(bill: readonly L[], returned: readonly L[]): L[] {
  const out = bill.map((l) => ({ ...l }));
  for (const r of returned) {
    const existing = out.find((l) => l.key === r.key);
    if (existing) {
      if (existing.unitPrice !== r.unitPrice) {
        throw new RangeError(`Price mismatch returning "${r.key}"`);
      }
      existing.qty += r.qty;
    } else {
      out.push({ ...r });
    }
  }
  return out;
}

/**
 * Remove `qty` units of one line (cashier ✕ on an unpaid item). The caller
 * records the reason; this only computes the new lines.
 */
export function removeQty<L extends BillLine>(lines: readonly L[], key: string, qty: number): L[] {
  const line = lines.find((l) => l.key === key);
  if (!line) throw new RangeError(`Unknown bill line "${key}"`);
  if (!Number.isInteger(qty) || qty < 1 || qty > line.qty) {
    throw new RangeError(`Cannot remove ${qty} of "${key}" (has ${line.qty})`);
  }
  return lines.flatMap((l) => (l.key !== key ? [l] : l.qty - qty > 0 ? [{ ...l, qty: l.qty - qty }] : []));
}

/** Sum check used by tests and sanity assertions. */
export function totalQty(lines: readonly BillLine[]): number {
  return lines.reduce((s, l) => s + l.qty, 0);
}
