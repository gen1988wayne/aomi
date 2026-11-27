import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => null }));
import { startOfToday } from "./data";

describe("startOfToday", () => {
  it("is local midnight in Kuala Lumpur (UTC+8)", () => {
    expect(startOfToday("Asia/Kuala_Lumpur", new Date("2026-11-27T03:00:00Z"))).toBe("2026-11-26T16:00:00.000Z");
    // 17:00 UTC = 01:00 next day in KL
    expect(startOfToday("Asia/Kuala_Lumpur", new Date("2026-11-27T17:00:00Z"))).toBe("2026-11-27T16:00:00.000Z");
  });
  it("works for UTC", () => {
    expect(startOfToday("UTC", new Date("2026-11-27T10:20:30Z"))).toBe("2026-11-27T00:00:00.000Z");
  });
});
