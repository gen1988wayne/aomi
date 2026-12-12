import { describe, expect, it } from "vitest";
import { sniffImage } from "./sniff";

const b = (...v: (number | string)[]) => new Uint8Array(v.flatMap((x) => (typeof x === "string" ? [...x].map((c) => c.charCodeAt(0)) : [x])));

describe("sniffImage", () => {
  it("knows JPEG, PNG and WebP by their first bytes", () => {
    expect(sniffImage(b(0xff, 0xd8, 0xff, 0xe0, 0, 0x10))).toEqual({ mime: "image/jpeg", ext: "jpg" });
    expect(sniffImage(b(0x89, "PNG", 0x0d, 0x0a, 0x1a, 0x0a, 0, 0))).toEqual({ mime: "image/png", ext: "png" });
    expect(sniffImage(b("RIFF", 1, 2, 3, 4, "WEBP"))).toEqual({ mime: "image/webp", ext: "webp" });
  });

  it("refuses files pretending to be pictures", () => {
    expect(sniffImage(b("<html><script>"))).toBeNull(); // web page
    expect(sniffImage(b("<svg xmlns="))).toBeNull(); // SVG can carry scripts
    expect(sniffImage(b("%PDF-1.7"))).toBeNull();
    expect(sniffImage(b("MZ", 0x90, 0))).toBeNull(); // Windows program
    expect(sniffImage(b("RIFF", 1, 2, 3, 4, "WAVE"))).toBeNull(); // sound file
    expect(sniffImage(b(0xff, 0xd8))).toBeNull(); // too short
    expect(sniffImage(new Uint8Array())).toBeNull();
  });
});
