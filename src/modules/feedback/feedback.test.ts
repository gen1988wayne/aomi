import { describe, expect, it } from "vitest";
import { cleanReviewUrl, isHappy, summarizeRatings } from "./feedback";

describe("feedback", () => {
  it("4 and 5 stars are happy", () => {
    expect(isHappy(4)).toBe(true);
    expect(isHappy(3)).toBe(false);
  });
  it("review links: https only", () => {
    expect(cleanReviewUrl(" https://g.page/r/abc/review ")).toBe("https://g.page/r/abc/review");
    expect(cleanReviewUrl("")).toBeNull();
    expect(cleanReviewUrl("http://g.page/r/abc")).toBe("invalid");
    expect(cleanReviewUrl("javascript:alert(1)")).toBe("invalid");
  });
  it("summary", () => {
    expect(summarizeRatings([5, 4, 5, 1])).toEqual({ count: 4, average: 3.8, stars: [1, 0, 0, 1, 2] });
    expect(summarizeRatings([]).average).toBeNull();
  });
});
