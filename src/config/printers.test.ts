import { describe, expect, it } from "vitest";
import { RECOMMENDED_PRINTERS, shopeeSearchUrl } from "./printers";

describe("recommended printers", () => {
  it("have unique ids and a Shopee search for the easy-to-buy ones", () => {
    expect(new Set(RECOMMENDED_PRINTERS.map((p) => p.id)).size).toBe(RECOMMENDED_PRINTERS.length);
    for (const p of RECOMMENDED_PRINTERS.filter((x) => x.group === "shopee")) expect(p.shopee, p.id).toBeTruthy();
  });
  it("Set up opens steps that match how the printer connects", () => {
    for (const p of RECOMMENDED_PRINTERS.filter((x) => x.status !== "soon")) expect(p.connect, p.id).toContain(p.setup);
  });
  it("builds a Shopee Malaysia search link", () => {
    expect(shopeeSearchUrl("Xprinter XP-N160II")).toBe("https://shopee.com.my/search?keyword=Xprinter%20XP-N160II");
  });
});
