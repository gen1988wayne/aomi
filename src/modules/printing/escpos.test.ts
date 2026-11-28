import { describe, expect, it } from "vitest";
import { buildJob, cut, decodeRasters, openDrawer, raster, toMonochrome } from "./escpos";

describe("ESC/POS", () => {
  it("drawer kick and cut bytes", () => {
    expect(openDrawer()).toEqual([0x1b, 0x70, 0, 25, 250]);
    expect(cut()).toEqual([0x1d, 0x56, 66, 0]);
  });
  it("raster header carries width in bytes and height, little-endian", () => {
    const bits = new Uint8Array(72 * 300);
    const b = raster(bits, 72, 300, 128);
    // 3 bands: 128 + 128 + 44
    expect(b.slice(0, 8)).toEqual([0x1d, 0x76, 0x30, 0, 72, 0, 128, 0]);
    const decoded = decodeRasters(Uint8Array.from(b));
    expect(decoded.map((d) => d.height)).toEqual([128, 128, 44]);
    expect(decoded.every((d) => d.bytesPerRow === 72)).toBe(true);
  });
  it("rejects mismatched sizes", () => {
    expect(() => raster(new Uint8Array(10), 72, 1)).toThrow();
  });
  it("a cash receipt job: init, image, feed, cut, drawer", () => {
    const img = toMonochrome(new Uint8Array(16 * 2 * 4), 16, 2); // all transparent → white
    const job = buildJob({ image: img, drawer: true });
    expect([...job.slice(0, 2)]).toEqual([0x1b, 0x40]);
    expect([...job.slice(-9)]).toEqual([0x1d, 0x56, 66, 0, 0x1b, 0x70, 0, 25, 250]);
    expect(decodeRasters(job)[0].bits.every((x) => x === 0)).toBe(true);
  });
  it("drawer only (no paper)", () => {
    expect([...buildJob({ drawer: true })]).toEqual([0x1b, 0x40, 0x1b, 0x70, 0, 25, 250]);
  });
});

describe("toMonochrome", () => {
  const px = (vals: [number, number, number, number][]) => Uint8Array.from(vals.flat());
  it("packs black pixels MSB first, transparent and light are white", () => {
    const row = px([[0, 0, 0, 255], [255, 255, 255, 255], [0, 0, 0, 0], [20, 20, 20, 255], [200, 200, 200, 255], [0, 0, 0, 255], [0, 0, 0, 255], [0, 0, 0, 255], [0, 0, 0, 255]]);
    const m = toMonochrome(row, 9, 1);
    expect(m.bytesPerRow).toBe(2);
    expect([...m.bits]).toEqual([0b10010111, 0b10000000]);
  });
  it("dithering turns mid-grey into roughly half black", () => {
    const n = 64;
    const grey = new Uint8Array(n * n * 4).map((_, i) => (i % 4 === 3 ? 255 : 128));
    const m = toMonochrome(grey, n, n, { dither: true });
    let black = 0;
    for (const byte of m.bits) for (let b = 0; b < 8; b++) black += (byte >> b) & 1;
    expect(black / (n * n)).toBeGreaterThan(0.4);
    expect(black / (n * n)).toBeLessThan(0.6);
  });
});
