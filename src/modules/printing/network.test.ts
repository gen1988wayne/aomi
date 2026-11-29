import { describe, expect, it } from "vitest";
import { cleanPrinterAddress, eposResult, eposUrl, eposXml } from "./epson";
import { rawbtUrl } from "./rawbt";
import { toBase64 } from "./bytes";

describe("Epson ePOS-Print", () => {
  it("accepts IP addresses and local names, rejects junk", () => {
    expect(cleanPrinterAddress(" 192.168.1.50 ")).toBe("192.168.1.50");
    expect(cleanPrinterAddress("http://192.168.1.50/")).toBe("192.168.1.50");
    expect(cleanPrinterAddress("192.168.1.50:8043")).toBe("192.168.1.50:8043");
    expect(cleanPrinterAddress("TM-m30III.local")).toBe("tm-m30iii.local");
    expect(cleanPrinterAddress("192.168.1.300")).toBeNull();
    expect(cleanPrinterAddress("a b")).toBeNull();
    expect(cleanPrinterAddress("")).toBeNull();
  });

  it("builds the print request: image, cut, drawer", () => {
    const xml = eposXml({ image: { bits: Uint8Array.from([0xff, 0x00, 0x0f, 0xf0]), bytesPerRow: 2, height: 2 }, drawer: true });
    expect(xml).toContain('<epos-print xmlns="http://www.epson-pos.com/schemas/2011/03/epos-print">');
    expect(xml).toContain(`<image width="16" height="2" color="color_1" mode="mono">${toBase64(Uint8Array.from([0xff, 0x00, 0x0f, 0xf0]))}</image>`);
    expect(xml.indexOf("<cut")).toBeGreaterThan(xml.indexOf("<image"));
    expect(xml).toContain('<pulse drawer="drawer_1" time="pulse_100"/>');
    // drawer only: no paper wasted
    expect(eposXml({ drawer: true })).not.toContain("<cut");
    expect(eposUrl("192.168.1.50")).toBe("https://192.168.1.50/cgi-bin/epos/service.cgi?devid=local_printer&timeout=10000");
  });

  it("reads the printer's reply", () => {
    expect(eposResult('<response success="true" code="" status="251658262" />')).toEqual({ ok: true });
    expect(eposResult('<response success="false" code="EPTR_COVER_OPEN" status="1" />')).toEqual({ ok: false, code: "EPTR_COVER_OPEN" });
    expect(eposResult("garbage")).toEqual({ ok: false, code: "unknown" });
  });
});

describe("RawBT bridge", () => {
  it("passes the ESC/POS bytes to the RawBT app", () => {
    expect(rawbtUrl(Uint8Array.from([0x1b, 0x40]))).toBe("intent:base64,G0A=#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;end;");
  });
  it("encodes large jobs", () => {
    const big = new Uint8Array(200_000).fill(65);
    expect(toBase64(big).length).toBe(Math.ceil(200_000 / 3) * 4);
  });
});
