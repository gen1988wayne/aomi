import { describe, expect, it } from "vitest";
import { defaultPickupMethod } from "./pickup";

describe("defaultPickupMethod", () => {
  it("prefers TNG, never cash, skips switched-off methods", () => {
    expect(defaultPickupMethod([{ id: "cash", on: true, cash: true }, { id: "card", on: true }, { id: "tng", on: true }])).toBe("tng");
    expect(defaultPickupMethod([{ id: "cash", on: true, cash: true }, { id: "tng", on: false }, { id: "duitnow", on: true }])).toBe("duitnow");
    expect(defaultPickupMethod([{ id: "cash", on: true, cash: true }])).toBeNull();
  });
});
