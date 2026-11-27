import { describe, expect, it } from "vitest";
import { createBusinessSchema, credentialsSchema } from "./schemas";

describe("createBusinessSchema", () => {
  it("trims and fills defaults", () => {
    expect(createBusinessSchema.parse({ name: "  Leafy Lane Cafe " })).toEqual({
      name: "Leafy Lane Cafe",
      outletName: "",
      currency: "MYR",
      locale: "en",
    });
  });
  it("rejects empty or long names and unknown currency/locale", () => {
    expect(createBusinessSchema.safeParse({ name: "   " }).error?.issues[0].message).toBe("nameRequired");
    expect(createBusinessSchema.safeParse({ name: "x".repeat(81) }).success).toBe(false);
    expect(createBusinessSchema.safeParse({ name: "A", currency: "SGD" }).success).toBe(false);
    expect(createBusinessSchema.safeParse({ name: "A", locale: "fr" }).success).toBe(false);
  });
});

describe("credentialsSchema", () => {
  it("normalises email", () => {
    expect(credentialsSchema.parse({ email: " Owner@Cafe.my ", password: "12345678" }).email).toBe("owner@cafe.my");
  });
  it("needs a valid email and 8+ char password", () => {
    expect(credentialsSchema.safeParse({ email: "nope", password: "12345678" }).error?.issues[0].message).toBe("emailInvalid");
    expect(credentialsSchema.safeParse({ email: "a@b.my", password: "short" }).error?.issues[0].message).toBe("weakPassword");
  });
});
