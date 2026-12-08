import { describe, expect, it } from "vitest";
import { formatPhone, isPhoneOnlyEmail, normalizePhone } from "./phone";

describe("normalizePhone", () => {
  it("reads Malaysian numbers written many ways", () => {
    for (const v of ["012-345 6789", "0123456789", "60123456789", "+60 12-345 6789", "123456789", "(012) 345-6789"]) expect(normalizePhone(v)).toBe("+60123456789");
    expect(normalizePhone("011-2345 6789")).toBe("+601123456789");
    expect(normalizePhone("03-2345 6789")).toBe("+60323456789");
  });
  it("keeps other countries when written with +", () => {
    expect(normalizePhone("+65 9123 4567")).toBe("+6591234567");
    expect(normalizePhone("+1 415 555 0100")).toBe("+14155550100");
  });
  it("rejects nonsense", () => {
    for (const v of ["", "abc", "012", "0123456789012345", "+0123456789", "012@345", "60012345678"]) expect(normalizePhone(v)).toBeNull();
  });
});

describe("formatPhone / hidden email", () => {
  it("formats Malaysian mobiles", () => {
    expect(formatPhone("+60123456789")).toBe("+60 12-345 6789");
    expect(formatPhone("+601123456789")).toBe("+60 11-2345 6789");
    expect(formatPhone("+6591234567")).toBe("+6591234567");
    expect(formatPhone(null)).toBe("");
  });
  it("spots phone-only logins", () => {
    expect(isPhoneOnlyEmail("o-abc@owner.aomi.invalid")).toBe(true);
    expect(isPhoneOnlyEmail("me@gmail.com")).toBe(false);
  });
});
