import { describe, expect, it } from "vitest";
import { clientIp, RATE_LIMITS, rateKey } from "./rate-limit-rules";

const h = (o: Record<string, string>) => ({ get: (n: string) => o[n] ?? null });

describe("rateKey", () => {
  it("hashes the subject so no email, phone or IP is stored", () => {
    const k = rateKey("ownerLoginEmail", "owner@cafe.my");
    expect(k).toMatch(/^ownerLoginEmail:[A-Za-z0-9_-]{43}$/);
    expect(k).not.toContain("cafe");
    expect(k.length).toBeLessThanOrEqual(200);
  });

  it("treats the same email in any case as one subject", () => {
    expect(rateKey("ownerLoginEmail", " Owner@Cafe.my ")).toBe(rateKey("ownerLoginEmail", "owner@cafe.my"));
  });

  it("keeps rules apart for the same subject", () => {
    expect(rateKey("memberLoginIp", "1.2.3.4")).not.toBe(rateKey("qrOrderIp", "1.2.3.4"));
  });
});

describe("clientIp", () => {
  it("prefers x-real-ip, then the first x-forwarded-for address", () => {
    expect(clientIp(h({ "x-real-ip": "1.1.1.1", "x-forwarded-for": "2.2.2.2" }))).toBe("1.1.1.1");
    expect(clientIp(h({ "x-forwarded-for": " 2.2.2.2 , 10.0.0.1" }))).toBe("2.2.2.2");
    expect(clientIp(h({}))).toBe("unknown");
  });
});

describe("RATE_LIMITS", () => {
  it("fit the database's limits (window up to 1 day)", () => {
    for (const r of Object.values(RATE_LIMITS)) {
      expect(r.limit).toBeGreaterThanOrEqual(1);
      expect(r.windowSeconds).toBeGreaterThanOrEqual(60);
      expect(r.windowSeconds).toBeLessThanOrEqual(86400);
    }
  });

  it("allow a busy cafe sharing one Wi-Fi more QR orders than one table may send", () => {
    expect(RATE_LIMITS.qrOrderIp.limit).toBeGreaterThan(10);
  });
});
