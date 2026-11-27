import { describe, expect, it } from "vitest";
import { isMediaPathFor, newMediaPath } from "./media";

const B = "11111111-1111-4111-8111-111111111111";
const O = "22222222-2222-4222-8222-222222222222";

describe("media paths", () => {
  it("accepts files in the right folder only", () => {
    expect(isMediaPathFor(`${B}/${O}/latte-abc.webp`, B, O)).toBe(true);
    expect(isMediaPathFor(`${O}/${B}/latte-abc.webp`, B, O)).toBe(false);
    expect(isMediaPathFor(`${B}/${O}/../x.webp`, B, O)).toBe(false);
    expect(isMediaPathFor(`${B}/${O}/x.svg`, B, O)).toBe(false);
    expect(isMediaPathFor(`${B}/${O}/a/b.webp`, B, O)).toBe(false);
  });
  it("new paths are valid", () => {
    const p = newMediaPath(B, O, "item photo!", "webp");
    expect(isMediaPathFor(p, B, O)).toBe(true);
    expect(p).toMatch(/\/itemphoto-[0-9a-f]{16}\.webp$/);
  });
});
