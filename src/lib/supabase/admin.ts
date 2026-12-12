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

type AdminClient = NonNullable<ReturnType<typeof createAdminClient>>;

/** A login's id by email, in one indexed database lookup (or null). */
export async function userIdByEmail(admin: AdminClient, email: string): Promise<string | null> {
  const { data, error } = await admin.rpc("auth_user_id_by_email", { p_email: email });
  return error || !data ? null : (data as string);
}
