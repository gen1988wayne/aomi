import { describe, expect, it } from "vitest";
import { keepPublicPageView } from "./SiteAnalytics";

const view = (url: string) => keepPublicPageView({ type: "pageview", url })?.url ?? null;

describe("analytics only counts public pages", () => {
  it("keeps the public website and strips query strings", () => {
    expect(view("https://aomi.my/")).toBe("https://aomi.my/");
    expect(view("https://aomi.my/privacy")).toBe("https://aomi.my/privacy");
    expect(view("https://aomi.my/help/cashier")).toBe("https://aomi.my/help/cashier");
    expect(view("https://aomi.my/login?next=%2Fapp%2Fo%2F123")).toBe("https://aomi.my/login");
    expect(view("https://aomi.my/signup#top")).toBe("https://aomi.my/signup");
  });
  it("never sends private links or owner screens", () => {
    for (const path of ["/t/abcDEF1234567890xyz", "/k/token123", "/p/1d2c3b4a", "/member/1d2c3b4a", "/s/tok", "/app", "/app/o/1/cashier", "/admin", "/demo", "/onboarding", "/privacyx", "/help/../t/x"]) {
      expect(view(`https://aomi.my${path}`), path).toBeNull();
    }
  });
});
