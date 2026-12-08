/**
 * Rate limits for public entry points. Kept apart from rate-limit.ts (server
 * only) so the rules and key building can be tested without a database.
 *
 * Per-IP limits are generous on purpose: a whole cafe's customers can share
 * one Wi-Fi address. Per-account limits (email, phone) are the tight ones.
 * The database already limits QR orders per table, staff calls per table,
 * scans per phone and open pickups per member; these add the missing ones.
 */
import { createHash } from "node:crypto";

export type RateRule = { limit: number; windowSeconds: number };

export const RATE_LIMITS = {
  /** Owner/staff login attempts for one email (password guessing). */
  ownerLoginEmail: { limit: 10, windowSeconds: 15 * 60 },
  /** Owner/staff login attempts from one IP across all emails. */
  ownerLoginIp: { limit: 30, windowSeconds: 15 * 60 },
  /** Password-reset and confirmation emails from one IP (Supabase's email quota is shared by everyone). */
  authEmailIp: { limit: 10, windowSeconds: 60 * 60 },
  /** The same emails to one address (stops flooding someone's inbox). */
  authEmailAddress: { limit: 3, windowSeconds: 60 * 60 },
  /** New AOMI accounts from one IP. */
  ownerSignupIp: { limit: 5, windowSeconds: 60 * 60 },
  /** Member PIN logins from one IP across all phones (PIN spraying). Each phone also locks after 5 wrong PINs. */
  memberLoginIp: { limit: 30, windowSeconds: 15 * 60 },
  /** New members from one IP (fake sign-ups). */
  memberJoinIp: { limit: 30, windowSeconds: 60 * 60 },
  /** QR orders from one IP across all tables and cafes (each table also allows 10 per 10 minutes). */
  qrOrderIp: { limit: 60, windowSeconds: 10 * 60 },
  /** Staff calls from one IP across all tables. */
  callStaffIp: { limit: 30, windowSeconds: 10 * 60 },
  /** Pickup orders from one IP across all members. */
  pickupIp: { limit: 30, windowSeconds: 60 * 60 },
  /** Payment screenshots uploaded by one member (storage filling). */
  pickupUploadMember: { limit: 10, windowSeconds: 60 * 60 },
  /** New businesses created by one login (fake tenants). */
  createBusinessUser: { limit: 5, windowSeconds: 24 * 60 * 60 },
  /** Backend Portal PIN tries on one business login (any Owner/Manager ID). Each person also locks after 5 wrong PINs. */
  portalPinLogin: { limit: 10, windowSeconds: 15 * 60 },
  /** Backend Portal PIN tries for one person per day. */
  portalPinPerson: { limit: 20, windowSeconds: 24 * 60 * 60 },
  /** Feedback from one IP (each café also takes at most 30 per 10 minutes). */
  feedbackIp: { limit: 10, windowSeconds: 60 * 60 },
  /** Demo cafe openings from one IP. */
  demoIp: { limit: 10, windowSeconds: 60 * 60 },
} as const satisfies Record<string, RateRule>;

export type RateRuleName = keyof typeof RATE_LIMITS;

/** Database key for a rule and its subject (IP, email, ...), hashed so no personal data is stored. */
export function rateKey(rule: RateRuleName, subject: string): string {
  const digest = createHash("sha256").update(`${rule}\n${subject.trim().toLowerCase()}`).digest("base64url");
  return `${rule}:${digest}`;
}

/**
 * The visitor's IP. On Vercel, x-real-ip and x-forwarded-for are set by
 * Vercel's edge and a client cannot fake them. Elsewhere, put the app behind
 * a proxy that overwrites these headers.
 */
export function clientIp(headers: { get(name: string): string | null }): string {
  const real = headers.get("x-real-ip")?.trim();
  if (real) return real;
  const first = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return first || "unknown";
}
