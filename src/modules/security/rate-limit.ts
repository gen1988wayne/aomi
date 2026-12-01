import "server-only";
import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { clientIp, RATE_LIMITS, rateKey, type RateRuleName } from "./rate-limit-rules";

export { RATE_LIMITS, type RateRuleName } from "./rate-limit-rules";

/**
 * Counts one attempt and says whether it may go ahead.
 * Fails open (allows) if the database can't be reached, so a database hiccup
 * never stops a cafe from taking orders; the database's own limits still apply.
 */
export async function allowRate(rule: RateRuleName, subject: string): Promise<boolean> {
  const db = createAdminClient();
  if (!db) return true;
  const { limit, windowSeconds } = RATE_LIMITS[rule];
  const { data, error } = await db.rpc("rate_limit_hit", { p_key: rateKey(rule, subject), p_limit: limit, p_window_seconds: windowSeconds });
  if (error) {
    console.error("rate_limit_hit failed", rule, error.message);
    return true;
  }
  return data !== false;
}

/** Same as allowRate, keyed on the visitor's IP. */
export async function allowRateForIp(rule: RateRuleName): Promise<boolean> {
  return allowRate(rule, clientIp(await headers()));
}
