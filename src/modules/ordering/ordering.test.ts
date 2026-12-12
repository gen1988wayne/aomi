import { describe, expect, it } from "vitest";
import { cartSchema, mergeCartLine, priceCart, type PricingItem } from "./ordering";

const LATTE = "11111111-1111-4111-8111-111111111111";
const KOPI = "22222222-2222-4222-8222-222222222222";
const menu: PricingItem[] = [
  {
    id: LATTE,
    price: 990,
    soldOut: false,
    optionGroups: [
      { name: "Size", name_ms: "", name_zh: "", name_th: "", name_id: "", name_vi: "", required: true, maxPicks: 1, choices: [{ name: "Regular", name_ms: "", name_zh: "", name_th: "", name_id: "", name_vi: "", price: 0 }, { name: "Large", name_ms: "", name_zh: "", name_th: "", name_id: "", name_vi: "", price: 200 }] },
    ],
  },
  { id: KOPI, price: 350, soldOut: true, optionGroups: [] },
];

describe("priceCart", () => {
  it("prices from the server menu", () => {
    const r = priceCart([{ itemId: LATTE, selection: [[1]], qty: 2, note: "less ice" }], menu);
    expect(r).toEqual({
      ok: true,
      subtotal: 2380,
      lines: [{ itemId: LATTE, qty: 2, unitPrice: 1190, options: [{ group: "Size", choice: "Large", price: 200 }], note: "less ice" }],
    });
  });
  it("rejects sold-out, unknown items and bad options", () => {
    expect(priceCart([{ itemId: KOPI, selection: [], qty: 1, note: "" }], menu)).toMatchObject({ ok: false, error: "soldOut" });
    expect(priceCart([{ itemId: "33333333-3333-4333-8333-333333333333", selection: [], qty: 1, note: "" }], menu)).toMatchObject({ ok: false, error: "unknownItem" });
    expect(priceCart([{ itemId: LATTE, selection: [[]], qty: 1, note: "" }], menu)).toMatchObject({ ok: false, error: "invalidOptions" });
    expect(priceCart([{ itemId: LATTE, selection: [[7]], qty: 1, note: "" }], menu)).toMatchObject({ ok: false, error: "invalidOptions" });
  });
  it("validates cart shape", () => {
    expect(cartSchema.safeParse([]).success).toBe(false);
    expect(cartSchema.safeParse([{ itemId: LATTE, selection: [[0]], qty: 51, note: "" }]).success).toBe(false);
    expect(cartSchema.safeParse([{ itemId: LATTE, selection: [[0]], qty: 0 }]).success).toBe(false);
    expect(cartSchema.safeParse([{ itemId: "x", selection: [], qty: 1 }]).success).toBe(false);
  });
});

describe("mergeCartLine", () => {
  it("adds quantities for identical lines, keeps different picks apart", () => {
    let cart = mergeCartLine([], { itemId: LATTE, selection: [[1]], qty: 1, note: "" });
    cart = mergeCartLine(cart, { itemId: LATTE, selection: [[1]], qty: 2, note: "" });
    cart = mergeCartLine(cart, { itemId: LATTE, selection: [[0]], qty: 1, note: "" });
    cart = mergeCartLine(cart, { itemId: LATTE, selection: [[1]], qty: 1, note: "hot" });
    expect(cart.map((l) => l.qty)).toEqual([3, 1, 1]);
  });
});
