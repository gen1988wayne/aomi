/**
 * Customer feedback (browser-safe rules, shared by AOMI products).
 * Google's rules: every customer may be offered the Google review link; happy
 * ones get it first, unhappy ones get a private note to the owner first.
 */
export const HAPPY_MIN = 4;
/** Ratings at or below this alert the cashier while the customer may still be there. */
export const ALERT_MAX = 2;
export const COMMENT_MAX = 500;

export const isHappy = (rating: number) => rating >= HAPPY_MIN;

/** A Google review link: https only, no spaces, sensible length (same rule as the database). */
export function cleanReviewUrl(input: string): string | null | "invalid" {
  const v = input.trim();
  if (!v) return null;
  return /^https:\/\/\S+$/.test(v) && v.length >= 12 && v.length <= 300 ? v : "invalid";
}

export type FeedbackSummary = { count: number; average: number | null; stars: [number, number, number, number, number] };

/** Count and average (to one decimal) of 1–5 star ratings. */
export function summarizeRatings(ratings: readonly number[]): FeedbackSummary {
  const stars: FeedbackSummary["stars"] = [0, 0, 0, 0, 0];
  for (const r of ratings) if (r >= 1 && r <= 5) stars[r - 1]++;
  const count = stars.reduce((a, b) => a + b, 0);
  const sum = stars.reduce((a, n, i) => a + n * (i + 1), 0);
  return { count, average: count ? Math.round((sum / count) * 10) / 10 : null, stars };
}
