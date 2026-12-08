/**
 * Company details shown on the Privacy Policy and Terms (/privacy, /terms).
 * Until filled in: the company shows as "AOMI", an empty registration number
 * or address is left out, and lines that need the contact email are hidden.
 */
export const LEGAL = {
  /** Registered company name, e.g. "AOMI Technologies Sdn Bhd". */
  company: "",
  /** SSM registration number, e.g. "202601012345 (1234567-A)". */
  regNo: "",
  /** Email for privacy requests and questions. */
  email: "",
  /** Registered business address. */
  address: "",
  /** Date the current versions took effect (YYYY-MM-DD). */
  updated: "2026-12-01",
} as const;
