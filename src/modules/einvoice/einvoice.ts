/**
 * Tax invoice requests (shared, browser-safe): a customer scans the QR on their
 * receipt and asks for a tax invoice in their name. Each country has its own
 * system, so the fields and rules come from the outlet's country:
 *   MY: LHDN MyInvois e-Invoice (other sales go into a monthly consolidated e-Invoice)
 *   TH: full tax invoice (ใบกำกับภาษีเต็มรูป)
 *   VN: e-invoice (hóa đơn điện tử)
 * Indonesia (restaurants charge PB1, not PPN) and USD outlets have no request.
 * Requests are open until the end of the receipt's month (outlet time zone).
 */
import type { CurrencyCode } from "@/modules/money";

export const INVOICE_COUNTRIES = ["MY", "TH", "VN"] as const;
export type InvoiceCountry = (typeof INVOICE_COUNTRIES)[number];

/** The outlet's invoice system follows its currency (fixed after the first sale). */
export function invoiceCountry(currency: CurrencyCode | string): InvoiceCountry | null {
  return currency === "MYR" ? "MY" : currency === "THB" ? "TH" : currency === "VND" ? "VN" : null;
}

// ---------------------------------------------------------------- buyer form

export type BuyerType = "individual" | "company";
export type Buyer = {
  type: BuyerType;
  name: string;
  /** Tax number: MY TIN, TH 13-digit tax ID, VN mã số thuế. */
  tin: string;
  /** MY: NRIC / PASSPORT / ARMY (individual) or BRN (company). */
  idType: string;
  idNo: string;
  /** MY: SST registration no. */
  sstNo: string;
  email: string;
  phone: string;
  address: string;
  postcode: string;
  city: string;
  /** MY: state code (01–17). */
  state: string;
  /** TH: 00000 = head office, else the 5-digit branch number. */
  branch: string;
};
export type BuyerKey = keyof Omit<Buyer, "type">;
export type FieldError = "required" | "format";

export type FieldSpec = { key: BuyerKey; required: boolean; kind: "text" | "email" | "tel" | "textarea" | "select"; options?: readonly string[] };

export const MY_ID_TYPES_INDIVIDUAL = ["NRIC", "PASSPORT", "ARMY"] as const;
export const MY_ID_TYPES_COMPANY = ["BRN"] as const;

/** LHDN state codes. */
export const MY_STATES: Record<string, string> = {
  "01": "Johor",
  "02": "Kedah",
  "03": "Kelantan",
  "04": "Melaka",
  "05": "Negeri Sembilan",
  "06": "Pahang",
  "07": "Pulau Pinang",
  "08": "Perak",
  "09": "Perlis",
  "10": "Selangor",
  "11": "Terengganu",
  "12": "Sabah",
  "13": "Sarawak",
  "14": "W.P. Kuala Lumpur",
  "15": "W.P. Labuan",
  "16": "W.P. Putrajaya",
  "17": "Not applicable",
};

/** LHDN's general TIN for buyers without one (individuals give their MyKad / passport instead) and for consolidated e-Invoices. */
export const MY_GENERAL_TIN = "EI00000000010";

/** The form for a country and buyer type, in display order. */
export function buyerFields(country: InvoiceCountry, type: BuyerType): FieldSpec[] {
  const company = type === "company";
  switch (country) {
    case "MY":
      return [
        { key: "name", required: true, kind: "text" },
        { key: "tin", required: company, kind: "text" },
        { key: "idType", required: true, kind: "select", options: company ? MY_ID_TYPES_COMPANY : MY_ID_TYPES_INDIVIDUAL },
        { key: "idNo", required: true, kind: "text" },
        ...(company ? [{ key: "sstNo", required: false, kind: "text" } as FieldSpec] : []),
        { key: "email", required: true, kind: "email" },
        { key: "phone", required: true, kind: "tel" },
        { key: "address", required: true, kind: "textarea" },
        { key: "postcode", required: true, kind: "text" },
        { key: "city", required: true, kind: "text" },
        { key: "state", required: true, kind: "select", options: Object.keys(MY_STATES) },
      ];
    case "TH":
      return [
        { key: "name", required: true, kind: "text" },
        { key: "tin", required: true, kind: "text" },
        ...(company ? [{ key: "branch", required: true, kind: "text" } as FieldSpec] : []),
        { key: "address", required: true, kind: "textarea" },
        { key: "postcode", required: true, kind: "text" },
        { key: "email", required: false, kind: "email" },
        { key: "phone", required: false, kind: "tel" },
      ];
    case "VN":
      return [
        { key: "name", required: true, kind: "text" },
        { key: "tin", required: company, kind: "text" },
        ...(company ? [] : [{ key: "idNo", required: false, kind: "text" } as FieldSpec]),
        { key: "address", required: company, kind: "textarea" },
        { key: "email", required: true, kind: "email" },
        { key: "phone", required: false, kind: "tel" },
      ];
  }
}

const LIMITS: Record<BuyerKey, number> = {
  name: 150,
  tin: 20,
  idType: 10,
  idNo: 20,
  sstNo: 40,
  email: 120,
  phone: 20,
  address: 300,
  postcode: 10,
  city: 60,
  state: 2,
  branch: 5,
};

/** Thai 13-digit tax ID / national ID with its check digit. */
export function validThaiTaxId(v: string): boolean {
  if (!/^\d{13}$/.test(v)) return false;
  const sum = [...v.slice(0, 12)].reduce((s, d, i) => s + Number(d) * (13 - i), 0);
  return (11 - (sum % 11)) % 10 === Number(v[12]);
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?\d{8,15}$/;

/** Checks one cleaned value; "" means fine. */
function checkFormat(country: InvoiceCountry, b: Buyer, key: BuyerKey): FieldError | "" {
  const v = b[key];
  if (!v) return "";
  if (key === "email") return EMAIL.test(v) ? "" : "format";
  if (key === "phone") return PHONE.test(v) ? "" : "format";
  if (country === "MY") {
    if (key === "tin") return /^[A-Z]{1,2}\d{8,13}$/.test(v) ? "" : "format";
    if (key === "idType") return ([...MY_ID_TYPES_INDIVIDUAL, ...MY_ID_TYPES_COMPANY] as string[]).includes(v) ? "" : "format";
    if (key === "idNo") {
      if (b.idType === "NRIC") return /^\d{12}$/.test(v) ? "" : "format";
      return /^[A-Z0-9]{5,20}$/.test(v) ? "" : "format";
    }
    if (key === "postcode") return /^\d{5}$/.test(v) ? "" : "format";
    if (key === "state") return v in MY_STATES ? "" : "format";
  }
  if (country === "TH") {
    if (key === "tin") return validThaiTaxId(v) ? "" : "format";
    if (key === "branch") return /^\d{5}$/.test(v) ? "" : "format";
    if (key === "postcode") return /^\d{5}$/.test(v) ? "" : "format";
  }
  if (country === "VN") {
    if (key === "tin") return /^\d{10}(-\d{3})?$/.test(v) ? "" : "format";
    if (key === "idNo") return /^\d{12}$/.test(v) ? "" : "format";
  }
  return "";
}

/** Tidy what the customer typed (spaces, dashes in numbers, upper case codes). */
function tidy(key: BuyerKey, raw: unknown): string {
  let v = typeof raw === "string" ? raw : "";
  v = key === "address" ? v.replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/\n{2,}/g, "\n").trim() : v.replace(/\s+/g, " ").trim();
  if (key === "email") v = v.toLowerCase();
  if (["tin", "idNo", "sstNo", "idType"].includes(key)) v = v.toUpperCase();
  if (key === "idNo" || key === "phone" || key === "postcode") v = v.replace(/[\s-]/g, "");
  if (key === "tin") v = v.replace(/\s/g, "");
  return v.slice(0, LIMITS[key]);
}

export type BuyerResult = { ok: true; buyer: Buyer } | { ok: false; errors: Partial<Record<BuyerKey, FieldError>> };

/** Validate a request form for the outlet's country. Fields that aren't on the form are dropped. */
export function cleanBuyer(country: InvoiceCountry, raw: Record<string, unknown>): BuyerResult {
  const type: BuyerType = raw.type === "company" ? "company" : "individual";
  const fields = buyerFields(country, type);
  const b: Buyer = { type, name: "", tin: "", idType: "", idNo: "", sstNo: "", email: "", phone: "", address: "", postcode: "", city: "", state: "", branch: "" };
  for (const f of fields) b[f.key] = tidy(f.key, raw[f.key]);
  if (country === "MY" && type === "company") b.idType = "BRN";
  if (country === "VN" && b.tin) b.tin = b.tin.replace(/\s/g, "");
  if (b.branch) b.branch = padBranch(b.branch);
  const errors: Partial<Record<BuyerKey, FieldError>> = {};
  for (const f of fields) {
    if (f.required && !b[f.key]) errors[f.key] = "required";
    else {
      const e = checkFormat(country, b, f.key);
      if (e) errors[f.key] = e;
    }
    if (f.kind === "select" && b[f.key] && f.options && !f.options.includes(b[f.key])) errors[f.key] = "format";
  }
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, buyer: b };
}

/** MY buyer TIN for the e-Invoice: their own, or the general TIN when an individual has none. */
export const myBuyerTin = (b: Buyer) => b.tin || MY_GENERAL_TIN;

// ---------------------------------------------------------------- seller

export type Seller = { tin: string; msic: string; activity: string; branch: string };
export const EMPTY_SELLER: Seller = { tin: "", msic: "", activity: "", branch: "" };

export function readSeller(raw: unknown): Seller {
  const o = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const s = (k: string, max: number) => (typeof o[k] === "string" ? (o[k] as string).trim().slice(0, max) : "");
  return { tin: s("tin", 20), msic: s("msic", 5), activity: s("activity", 300), branch: s("branch", 5) };
}

export type SellerResult = { ok: true; seller: Seller } | { ok: false; errors: Partial<Record<keyof Seller, FieldError>> };

/** Thai branch numbers are 5 digits: "0" → 00000 (head office), "12" → 00012. */
export function padBranch(v: string): string {
  return /^\d{1,5}$/.test(v) ? v.padStart(5, "0") : v;
}

/** The café's own tax details, needed before requests can be switched on. */
export function cleanSeller(country: InvoiceCountry, raw: Record<string, unknown>): SellerResult {
  const s = readSeller({
    ...raw,
    tin: typeof raw.tin === "string" ? raw.tin.replace(/[\s-]/g, "").toUpperCase() : "",
    msic: typeof raw.msic === "string" ? raw.msic.replace(/\s/g, "") : "",
    branch: typeof raw.branch === "string" ? raw.branch.replace(/\s/g, "") : "",
  });
  if (country === "VN" && typeof raw.tin === "string") s.tin = raw.tin.replace(/\s/g, "").slice(0, 14);
  const errors: Partial<Record<keyof Seller, FieldError>> = {};
  if (country === "MY") {
    if (!s.tin) errors.tin = "required";
    else if (!/^[A-Z]{1,2}\d{8,13}$/.test(s.tin)) errors.tin = "format";
    if (!s.msic) errors.msic = "required";
    else if (!/^\d{5}$/.test(s.msic)) errors.msic = "format";
    if (!s.activity) errors.activity = "required";
    s.branch = "";
  }
  if (country === "TH") {
    if (!s.tin) errors.tin = "required";
    else if (!validThaiTaxId(s.tin)) errors.tin = "format";
    s.branch = s.branch ? padBranch(s.branch) : "00000";
    if (!/^\d{5}$/.test(s.branch)) errors.branch = "format";
    s.msic = "";
    s.activity = "";
  }
  if (country === "VN") {
    if (!s.tin) errors.tin = "required";
    else if (!/^\d{10}(-\d{3})?$/.test(s.tin)) errors.tin = "format";
    s.msic = "";
    s.activity = "";
    s.branch = "";
  }
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, seller: s };
}

// ---------------------------------------------------------------- months

function ym(at: Date, timeZone: string) {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit" })
    .formatToParts(at)
    .reduce<Record<string, string>>((a, x) => ((a[x.type] = x.value), a), {});
  return `${p.year}-${p.month}`;
}

/** The receipt's month in the outlet's time zone, e.g. "2026-12". */
export const localMonth = (iso: string, timeZone: string) => ym(new Date(iso), timeZone);

/** Requests are open while the receipt's month (outlet time) hasn't ended. */
export function canRequest(paidAt: string, timeZone: string, now = new Date()): boolean {
  return localMonth(paidAt, timeZone) === ym(now, timeZone);
}

/** The last calendar day a receipt can be requested on, "YYYY-MM-DD". */
export function lastRequestDay(paidAt: string, timeZone: string): string {
  const [y, m] = localMonth(paidAt, timeZone).split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/** MY: the consolidated e-Invoice for a month is due within 7 days after it ends. */
export function consolidatedDueDay(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 7)).toISOString().slice(0, 10);
}

/** First instant of a local month and of the next one, as ISO timestamps (for queries). */
export function monthRange(month: string, timeZone: string): { from: string; to: string } {
  const [y, m] = month.split("-").map(Number);
  const start = (yy: number, mm: number) => {
    const guess = Date.UTC(yy, mm - 1, 1);
    // Offset of the zone at that moment (minutes), from its wall-clock reading.
    const p = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date(guess))
      .reduce<Record<string, string>>((a, x) => ((a[x.type] = x.value), a), {});
    const wall = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
    return new Date(guess - (wall - guess)).toISOString();
  };
  return { from: start(y, m), to: m === 12 ? start(y + 1, 1) : start(y, m + 1) };
}

/** The last `n` months up to now, newest first ("YYYY-MM"). */
export function recentMonths(timeZone: string, n = 3, now = new Date()): string[] {
  const [y, m] = ym(now, timeZone).split("-").map(Number);
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    return d.toISOString().slice(0, 7);
  });
}

/**
 * MY consolidated e-Invoice reminder: from the 1st to the 7th (local time) this
 * returns last month ("2026-11"), whose consolidated e-Invoice is due on the 7th.
 * Any other day: null.
 */
export function consolidatedReminder(timeZone: string, now = new Date()): string | null {
  const day = Number(new Intl.DateTimeFormat("en-GB", { timeZone, day: "numeric" }).format(now));
  return day <= 7 ? recentMonths(timeZone, 2, now)[1] : null;
}
