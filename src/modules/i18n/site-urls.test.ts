import { describe, expect, it } from "vitest";
import { basePage, languageAlternates, localizedPath, parseLocalizedPath } from "./site-urls";

describe("language addresses", () => {
  it("builds prefixed paths, English unprefixed", () => {
    expect(localizedPath("/", "en")).toBe("/");
    expect(localizedPath("/", "ms")).toBe("/ms");
    expect(localizedPath("/", "th")).toBe("/th");
    expect(localizedPath("/privacy", "zh")).toBe("/zh/privacy");
  });
  it("gives the English address where a page isn't translated", () => {
    expect(localizedPath("/privacy", "th")).toBe("/privacy");
    expect(localizedPath("/terms", "vi")).toBe("/terms");
  });
  it("parses only known pages in their languages", () => {
    expect(parseLocalizedPath("/ms")).toEqual({ locale: "ms", page: "/" });
    expect(parseLocalizedPath("/zh/")).toEqual({ locale: "zh", page: "/" });
    expect(parseLocalizedPath("/id")).toEqual({ locale: "id", page: "/" });
    expect(parseLocalizedPath("/ms/terms")).toEqual({ locale: "ms", page: "/terms" });
    expect(parseLocalizedPath("/th/privacy")).toBeNull();
    expect(parseLocalizedPath("/ms/app")).toBeNull();
    expect(parseLocalizedPath("/en")).toBeNull();
    expect(parseLocalizedPath("/msx")).toBeNull();
    expect(parseLocalizedPath("/t/abc")).toBeNull();
  });
  it("finds the base page", () => {
    expect(basePage("/")).toBe("/");
    expect(basePage("/zh/privacy")).toBe("/privacy");
    expect(basePage("/vi")).toBe("/");
    expect(basePage("/signup")).toBeNull();
  });
  it("lists the page's languages plus x-default", () => {
    expect(languageAlternates("/terms", "ms")).toEqual({
      canonical: "/ms/terms",
      languages: { en: "/terms", ms: "/ms/terms", "zh-Hans": "/zh/terms", "x-default": "/terms" },
    });
    expect(Object.keys(languageAlternates("/", "th").languages)).toEqual(["en", "ms", "zh-Hans", "th", "id", "vi", "x-default"]);
    expect(languageAlternates("/", "th").canonical).toBe("/th");
  });
});
