import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
process.env.MEMBER_SESSION_SECRET = "test-secret";
const { hashPin, verifyPin, readMemberSession, signMemberSession } = await import("./auth");

const M = "11111111-2222-3333-4444-555555555555";
const B = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

describe("member PIN", () => {
  it("is stored salted and verified", () => {
    const h = hashPin("2468");
    expect(h.split("$")).toHaveLength(3);
    expect(hashPin("2468")).not.toBe(h);
    expect(verifyPin("2468", h)).toBe(true);
    expect(verifyPin("2469", h)).toBe(false);
    expect(verifyPin("2468", "garbage")).toBe(false);
  });
});

describe("member session cookie", () => {
  it("reads back only for the same business and before it expires", () => {
    const t = 1_000_000_000_000;
    const { value } = signMemberSession(M, B, t);
    expect(readMemberSession(value, B, t)).toBe(M);
    expect(readMemberSession(value, "ffffffff-bbbb-cccc-dddd-eeeeeeeeeeee", t)).toBeNull();
    expect(readMemberSession(value, B, t + 200 * 86400_000)).toBeNull();
  });
  it("rejects a changed cookie", () => {
    const { value } = signMemberSession(M, B);
    const forged = value.replace(M, "99999999-2222-3333-4444-555555555555");
    expect(readMemberSession(forged, B)).toBeNull();
    expect(readMemberSession(undefined, B)).toBeNull();
    expect(readMemberSession("a.b.c", B)).toBeNull();
  });
});
