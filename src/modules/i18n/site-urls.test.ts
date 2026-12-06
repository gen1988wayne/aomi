import { describe, expect, it } from "vitest";
import { basePage, languageAlternates, localizedPath, parseLocalizedPath } from "./site-urls";

describe("language addresses", () => {
  it("builds prefixed paths, English unprefixed", () => {
    expect(localizedPath("/", "en")).toBe("/");
    expect(localizedPath("/", "ms")).toBe("/ms");
    expect(localizedPath("/privacy", "zh")).toBe("/zh/privacy");
  });
  it("parses only known pages", () => {
    expect(parseLocalizedPath("/ms")).toEqual({ locale: "ms", page: "/" });
    expect(parseLocalizedPath("/zh/")).toEqual({ locale: "zh", page: "/" });
    expect(parseLocalizedPath("/ms/terms")).toEqual({ locale: "ms", page: "/terms" });
    expect(parseLocalizedPath("/ms/app")).toBeNull();
    expect(parseLocalizedPath("/en")).toBeNull();
    expect(parseLocalizedPath("/msx")).toBeNull();
    expect(parseLocalizedPath("/t/abc")).toBeNull();
  });
  it("finds the base page", () => {
    expect(basePage("/")).toBe("/");
    expect(basePage("/zh/privacy")).toBe("/privacy");
    expect(basePage("/signup")).toBeNull();
  });
  it("lists every language plus x-default", () => {
    expect(languageAlternates("/terms", "ms")).toEqual({
      canonical: "/ms/terms",
      languages: { en: "/terms", ms: "/ms/terms", "zh-Hans": "/zh/terms", "x-default": "/terms" },
    });
  });
});
