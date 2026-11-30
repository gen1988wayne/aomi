import { describe, expect, it } from "vitest";
import { scanKind } from "./scanner";

describe("scanKind", () => {
  it("knows member cards and vouchers, refuses anything else", () => {
    expect(scanKind("AOMI-M:+60123456789")).toBe("member");
    expect(scanKind(" AOMI-V:ABCD2345 ")).toBe("voucher");
    expect(scanKind("https://example.com")).toBeNull();
    expect(scanKind("AOMI-M:+6012<script>")).toBeNull();
    expect(scanKind("AOMI-X:ABCD2345")).toBeNull();
  });
});
