/**
 * Money module (shared across AOMI products).
 *
 * All amounts are integers in minor units ("sen" for MYR, cents for USD).
 * Never store or add money as floating point. Rates are basis points
 * (1 bp = 0.01%), so 6% SST = 600 bp and 10% service charge = 1000 bp.
 */

export type Minor = number;

export const CURRENCIES = {
  MYR: { code: "MYR", symbol: "RM", minorDigits: 2, cashRoundingUnit: 5 },
  USD: { code: "USD", symbol: "USD", minorDigits: 2, cashRoundingUnit: 1 },
} as const;

export type CurrencyCode = keyof typeof CURRENCIES;
export const CURRENCY_CODES = Object.keys(CURRENCIES) as CurrencyCode[];

export function isCurrencyCode(v: unknown): v is CurrencyCode {
  return typeof v === "string" && v in CURRENCIES;
}

function assertMinor(n: number, label = "amount"): void {
  if (!Number.isSafeInteger(n)) {
    throw new RangeError(`${label} must be an integer in minor units, got ${n}`);
  }
}

/**
 * Parse a user-entered decimal ("12.9", "RM 1,234.50", 9.9) into minor units.
 * Rejects more than 2 decimals rather than silently rounding prices.
 */
export function toMinor(input: string | number): Minor {
  const raw = typeof input === "number" ? input.toFixed(2) : input;
  const cleaned = raw.replace(/[^0-9.\-]/g, "");
  const m = /^(-)?(\d*)(?:\.(\d{0,2}))?$/.exec(cleaned);
  if (!m || (m[2] === "" && (m[3] ?? "") === "")) {
    throw new RangeError(`Not a valid amount: "${input}"`);
  }
  const whole = Number(m[2] || "0");
  const frac = Number((m[3] ?? "").padEnd(2, "0") || "0");
  const value = whole * 100 + frac;
  assertMinor(value);
  return m[1] ? -value : value;
}

/** Plain "12.90" string (no symbol), as used on receipts and exports. */
export function toDecimalString(amount: Minor): string {
  assertMinor(amount);
  const sign = amount < 0 ? "-" : "";
  const abs = Math.abs(amount);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

/** "RM 12.90" / "-RM 0.02" / "RM 7,568.87" / "USD 3.90". Screens only; receipts and exports use toDecimalString. */
export function formatMoney(amount: Minor, currency: CurrencyCode): string {
  const [whole, frac] = toDecimalString(Math.abs(amount)).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${amount < 0 ? "-" : ""}${CURRENCIES[currency].symbol} ${grouped}.${frac}`;
}

/** Round a non-negative or negative ratio n/d half away from zero, integers only. */
export function divRoundHalfUp(n: number, d: number): number {
  if (d <= 0 || !Number.isSafeInteger(n) || !Number.isSafeInteger(d)) {
    throw new RangeError("divRoundHalfUp needs safe integers and a positive divisor");
  }
  const sign = n < 0 ? -1 : 1;
  const a = Math.abs(n);
  return sign * Math.floor((2 * a + d) / (2 * d));
}

/** amount × rate (basis points), rounded half-up to the nearest minor unit. */
export function applyRate(amount: Minor, rateBp: number): Minor {
  assertMinor(amount);
  if (!Number.isInteger(rateBp) || rateBp < 0 || rateBp > 10000) {
    throw new RangeError(`Rate must be 0..10000 basis points, got ${rateBp}`);
  }
  return divRoundHalfUp(amount * rateBp, 10000);
}

/**
 * Round to the nearest cash unit (Bank Negara Malaysia rounding mechanism for
 * MYR: nearest 5 sen; .01/.02 down, .03/.04 up, .06/.07 down, .08/.09 up).
 */
export function roundToCashUnit(amount: Minor, unit: number): Minor {
  assertMinor(amount);
  if (unit <= 1) return amount;
  const sign = amount < 0 ? -1 : 1;
  const a = Math.abs(amount);
  const r = a % unit;
  const down = a - r;
  return sign * (r * 2 < unit ? down : down + unit);
}

export type TaxSettings = {
  /** Service charge rate in basis points (1000 = 10%). */
  serviceChargeBp: number;
  /** SST rate in basis points (600 = 6%). Charged on subtotal + service charge. */
  sstBp: number;
  /** Apply cash rounding when the payment is cash. */
  cashRounding: boolean;
};

export type BillTotals = {
  subtotal: Minor;
  serviceCharge: Minor;
  sst: Minor;
  /** Cash rounding adjustment, may be negative. 0 unless paid in cash. */
  rounding: Minor;
  total: Minor;
  /** Voucher discount (only present when there is one). */
  discount?: Minor;
};

/**
 * subtotal → service charge → SST on (subtotal + service) → cash rounding.
 * Rounding applies only when `isCash` is true and the outlet has it switched on.
 */
export function calcTotals(
  subtotal: Minor,
  settings: TaxSettings,
  currency: CurrencyCode,
  isCash: boolean,
  /** Voucher discount, taken off the subtotal before service charge and SST. */
  discount: Minor = 0,
): BillTotals {
  assertMinor(subtotal, "subtotal");
  assertMinor(discount, "discount");
  if (discount < 0 || discount > subtotal) throw new RangeError(`Discount must be 0..subtotal, got ${discount}`);
  const net = subtotal - discount;
  const serviceCharge = applyRate(net, settings.serviceChargeBp);
  const sst = applyRate(net + serviceCharge, settings.sstBp);
  const beforeRounding = net + serviceCharge + sst;
  const total =
    isCash && settings.cashRounding
      ? roundToCashUnit(beforeRounding, CURRENCIES[currency].cashRoundingUnit)
      : beforeRounding;
  return { subtotal, serviceCharge, sst, rounding: total - beforeRounding, total, ...(discount ? { discount } : {}) };
}

export type VoucherRule = { kind: "percent" | "amount"; /** basis points for percent, minor units for amount */ value: number; minSpend: number };

/**
 * A voucher's discount on a subtotal: % off (rounded half up) or a fixed
 * amount, never more than the subtotal. null when the minimum spend isn't met.
 * Mirrored in SQL by public.voucher_discount.
 */
export function discountFor(subtotal: Minor, v: VoucherRule): Minor | null {
  assertMinor(subtotal, "subtotal");
  if (subtotal < v.minSpend) return null;
  const raw = v.kind === "percent" ? divRoundHalfUp(subtotal * v.value, 10000) : v.value;
  return Math.min(subtotal, raw);
}

/** A manual discount at the till: percent in basis points (1–10000) or an amount in minor units. */
export type ManualDiscount = { kind: "percent" | "amount"; value: number };

/** Is this a discount the till may send? (Mirrored by the checks in SQL pay_bill_member.) */
export function isValidManualDiscount(d: ManualDiscount): boolean {
  return (d.kind === "percent" || d.kind === "amount") && Number.isSafeInteger(d.value) && d.value > 0 && (d.kind === "amount" || d.value <= 10000);
}

/** The manual discount on a subtotal: like a voucher with no minimum spend, never more than the subtotal. */
export function manualDiscountFor(subtotal: Minor, d: ManualDiscount): Minor {
  if (!isValidManualDiscount(d)) throw new RangeError(`Bad manual discount ${JSON.stringify(d)}`);
  return discountFor(subtotal, { kind: d.kind, value: d.value, minSpend: 0 }) ?? 0;
}

/** Points for a payment: whole points per currency unit paid. */
export function pointsFor(total: Minor, perUnit: number): number {
  return Math.max(0, Math.floor((total * perUnit) / 100));
}

/** Unit price of a line = item price + sum of chosen option prices. */
export function lineUnitPrice(basePrice: Minor, optionPrices: readonly Minor[] = []): Minor {
  assertMinor(basePrice, "basePrice");
  return optionPrices.reduce((s, p) => {
    assertMinor(p, "option price");
    return s + p;
  }, basePrice);
}

export type PricedLine = { unitPrice: Minor; qty: number };

export function lineTotal(line: PricedLine): Minor {
  assertMinor(line.unitPrice, "unitPrice");
  if (!Number.isInteger(line.qty) || line.qty < 0) {
    throw new RangeError(`Quantity must be a whole number ≥ 0, got ${line.qty}`);
  }
  return line.unitPrice * line.qty;
}

export function subtotalOf(lines: readonly PricedLine[]): Minor {
  return lines.reduce((s, l) => s + lineTotal(l), 0);
}

export type CashResult =
  | { ok: true; change: Minor }
  | { ok: false; short: Minor };

export function cashChange(total: Minor, received: Minor): CashResult {
  assertMinor(total);
  assertMinor(received);
  return received >= total
    ? { ok: true, change: received - total }
    : { ok: false, short: total - received };
}

/**
 * Quick cash buttons: next whole unit, next 10, next 50, then 100 — each only
 * if it covers the total, without duplicates, up to 4 buttons.
 * e.g. RM 11.35 → RM 12, 20, 50, 100.
 */
export function quickCashAmounts(total: Minor): Minor[] {
  assertMinor(total);
  const ceilTo = (step: number) => Math.ceil(total / step) * step;
  const candidates = [ceilTo(100), ceilTo(1000), ceilTo(5000), 10000];
  const out: Minor[] = [];
  for (const c of candidates) if (c >= total && c > 0 && !out.includes(c)) out.push(c);
  return out.slice(0, 4);
}

/** "6" / "6.5" / "10%" → basis points (600 / 650 / 1000). Up to 2 decimals, 0–100%. */
export function percentToBp(input: string): number {
  const m = /^\s*(\d{1,3})(?:\.(\d{1,2}))?\s*%?\s*$/.exec(input);
  if (!m) throw new RangeError(`Not a percentage: "${input}"`);
  const bp = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0") || "0");
  if (bp > 10000) throw new RangeError("Percentage above 100");
  return bp;
}

/** 650 → "6.5", 600 → "6", 0 → "0". */
export function bpToPercent(bp: number): string {
  const whole = Math.floor(bp / 100);
  const frac = bp % 100;
  return frac ? `${whole}.${String(frac).padStart(2, "0").replace(/0$/, "")}` : String(whole);
}
