import { describe, expect, it } from "vitest";
import { isPinOnlyEmail, pinDigest, pinMatches } from "./pin";

describe("staff PIN", () => {
  it("matches the database digest (sha256 of salt:pin, hex)", () => {
    expect(pinDigest("abc", "1234")).toBe("1755a2d5b309d75bede226f2b6cf858bb14287b917e76ad3b943de0dda4683fb");
  });
  it("checks PINs", () => {
    const h = pinDigest("salt1", "2468");
    expect(pinMatches("salt1", h, "2468")).toBe(true);
    expect(pinMatches("salt1", h, "2469")).toBe(false);
    expect(pinMatches(null, h, "2468")).toBe(false);
    expect(pinMatches("salt1", h, "24")).toBe(false);
    expect(pinMatches("salt1", h, "2468; drop")).toBe(false);
  });
  it("spots PIN-only staff logins", () => {
    expect(isPinOnlyEmail("s-x@staff.aomi.invalid")).toBe(true);
    expect(isPinOnlyEmail("ali@gmail.com")).toBe(false);
  });
});
