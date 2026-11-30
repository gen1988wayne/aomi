import { describe, expect, it } from "vitest";
import { fillBirthdayMessage, whatsappLink } from "./birthday";

describe("birthday message", () => {
  it("fills the placeholders", () => {
    expect(fillBirthdayMessage("Happy birthday {name}! {cafe} gift: {voucher}. {link}", { name: "Ali", cafe: "Leafy", voucher: "20% off", link: "https://x/m" })).toBe(
      "Happy birthday Ali! Leafy gift: 20% off. https://x/m",
    );
  });
  it("tidies an empty voucher and keeps unknown braces", () => {
    expect(fillBirthdayMessage("Hi {name}, {voucher} see you {soon}", { name: "Bee", cafe: "", voucher: "", link: "" })).toBe("Hi Bee, see you {soon}");
  });
  it("builds a wa.me link with digits only and encoded text", () => {
    expect(whatsappLink("+60123456789", "Hi Ali & co 🎂")).toBe("https://wa.me/60123456789?text=Hi%20Ali%20%26%20co%20%F0%9F%8E%82");
  });
});
