import { describe, expect, it } from "vitest";
import { formatPhone, maskPhone, normalizePhone, PIN_RE } from "./phone";

describe("phone numbers", () => {
  it("accepts the usual Malaysian ways of typing a number", () => {
    for (const v of ["012-345 6789", "0123456789", "60123456789", "+60 12-345 6789", "123456789"]) expect(normalizePhone(v), v).toBe("+60123456789");
    expect(normalizePhone("011-2345 6789")).toBe("+601123456789");
  });
  it("keeps foreign numbers given with a country code", () => {
    expect(normalizePhone("+65 9123 4567")).toBe("+6591234567");
  });
  it("rejects junk", () => {
    for (const v of ["", "abc", "012", "+60 1", "0123-abc-678", "+601234567890123"]) expect(normalizePhone(v), v).toBeNull();
  });
  it("formats and masks for display", () => {
    expect(formatPhone("+60123456789")).toBe("012-345 6789");
    expect(formatPhone("+601123456789")).toBe("011-2345 6789");
    expect(formatPhone("+6591234567")).toBe("+6591234567");
    expect(maskPhone("+60123456789")).toBe("•••• 6789");
  });
  it("PIN is 4 to 6 digits", () => {
    expect(PIN_RE.test("1234")).toBe(true);
    expect(PIN_RE.test("123456")).toBe(true);
    expect(PIN_RE.test("123")).toBe(false);
    expect(PIN_RE.test("12a4")).toBe(false);
  });
});
