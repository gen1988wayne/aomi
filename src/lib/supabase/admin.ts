import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { supabaseEnv } from "./env";

/**
 * Privileged client for server code that must act without a signed-in user
 * (public QR ordering). Bypasses RLS: callers must do their own checks.
 */
export function createAdminClient() {
  const env = supabaseEnv();
  const secret = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!env || !secret) return null;
  return createSupabaseClient(env.url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
}
