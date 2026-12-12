/**
 * App signing secret (member login cookies, the demo login).
 *
 * AOMI_SESSION_SECRET is its own random value, separate from the Supabase
 * secret key, so changing one never breaks the other and one leak doesn't
 * expose both. Each use gets its own key derived from it ("purpose").
 *
 * Rotation: put the old value in AOMI_SESSION_SECRET_PREVIOUS and a new one
 * in AOMI_SESSION_SECRET. Cookies signed with the old one keep working until
 * they expire; new cookies use the new one.
 */
import { createHmac } from "node:crypto";

export type SecretPurpose = "member-session-v1" | "demo-login-v1" | "portal-session-v1";

export const MIN_SECRET_LENGTH = 32;
/** Used only in local development and tests, never in production. */
const DEV_SECRET = "aomi-local-development-secret-not-for-production";

type Env = Record<string, string | undefined>;

export class MissingSecretError extends Error {}

function checked(value: string | undefined, env: Env, name: string): string | null {
  const v = value?.trim();
  if (!v) return null;
  if (v.length < MIN_SECRET_LENGTH) throw new MissingSecretError(`${name} must be at least ${MIN_SECRET_LENGTH} characters`);
  if (v === env.SUPABASE_SECRET_KEY?.trim() || v === env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    throw new MissingSecretError(`${name} must not be the Supabase secret key`);
  }
  return v;
}

/** The root secrets: current first, then the previous one (for verifying only). */
export function rootSecrets(env: Env = process.env): string[] {
  const current = checked(env.AOMI_SESSION_SECRET, env, "AOMI_SESSION_SECRET");
  const previous = checked(env.AOMI_SESSION_SECRET_PREVIOUS, env, "AOMI_SESSION_SECRET_PREVIOUS");
  if (!current) {
    if (env.NODE_ENV === "production") {
      throw new MissingSecretError("AOMI_SESSION_SECRET is not set. Add a random value of 32+ characters in the hosting settings.");
    }
    return [DEV_SECRET];
  }
  return previous && previous !== current ? [current, previous] : [current];
}

const derive = (root: string, purpose: SecretPurpose) => createHmac("sha256", root).update(`aomi:${purpose}`).digest("hex");

/** Key for signing new data. */
export function signingKey(purpose: SecretPurpose, env: Env = process.env): string {
  return derive(rootSecrets(env)[0], purpose);
}

/** Keys accepted when checking a signature (current, then previous). */
export function verifyingKeys(purpose: SecretPurpose, env: Env = process.env): string[] {
  return rootSecrets(env).map((r) => derive(r, purpose));
}
