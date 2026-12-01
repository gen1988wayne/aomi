import { describe, expect, it } from "vitest";
import { MissingSecretError, rootSecrets, signingKey, verifyingKeys } from "./secrets";

const A = "a".repeat(40);
const B = "b".repeat(40);

describe("app secret", () => {
  it("is required in production", () => {
    expect(() => rootSecrets({ NODE_ENV: "production" })).toThrow(MissingSecretError);
    // The Supabase key is no longer a fallback.
    expect(() => rootSecrets({ NODE_ENV: "production", SUPABASE_SECRET_KEY: A })).toThrow(MissingSecretError);
  });

  it("uses a fixed development value outside production", () => {
    expect(rootSecrets({ NODE_ENV: "development" })).toHaveLength(1);
    expect(rootSecrets({ NODE_ENV: "test" })).toEqual(rootSecrets({}));
  });

  it("refuses short values and the Supabase secret key", () => {
    expect(() => rootSecrets({ AOMI_SESSION_SECRET: "short" })).toThrow(/at least 32/);
    expect(() => rootSecrets({ AOMI_SESSION_SECRET: A, SUPABASE_SECRET_KEY: A })).toThrow(/Supabase/);
    expect(() => rootSecrets({ AOMI_SESSION_SECRET: A, AOMI_SESSION_SECRET_PREVIOUS: "x" })).toThrow(/PREVIOUS/);
  });

  it("derives a different key per purpose", () => {
    const env = { NODE_ENV: "production", AOMI_SESSION_SECRET: A };
    expect(signingKey("member-session-v1", env)).not.toBe(signingKey("demo-login-v1", env));
    expect(signingKey("member-session-v1", env)).not.toContain(A);
  });

  it("signs with the new secret and still accepts the previous one", () => {
    const old = { NODE_ENV: "production", AOMI_SESSION_SECRET: A };
    const rotated = { NODE_ENV: "production", AOMI_SESSION_SECRET: B, AOMI_SESSION_SECRET_PREVIOUS: A };
    expect(signingKey("member-session-v1", rotated)).not.toBe(signingKey("member-session-v1", old));
    expect(verifyingKeys("member-session-v1", rotated)).toEqual([signingKey("member-session-v1", rotated), signingKey("member-session-v1", old)]);
  });
});
