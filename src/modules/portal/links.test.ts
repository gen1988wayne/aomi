import { describe, expect, it } from "vitest";
import { screenHref, settingsHref } from "./links";

describe("portal links", () => {
  it("sends owner settings to the portal and daily ones to the café screen", () => {
    expect(settingsHref("o1", "taxes")).toBe("/portal/o/o1/settings?s=taxes");
    expect(settingsHref("o1", "printer")).toBe("/app/o/o1/settings?s=printer");
    expect(screenHref("o1", "settings?s=staff")).toBe("/portal/o/o1/settings?s=staff");
    expect(screenHref("o1", "settings?s=display")).toBe("/app/o/o1/settings?s=display");
    expect(screenHref("o1", "menu")).toBe("/app/o/o1/menu");
  });
});
