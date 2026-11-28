/**
 * ESC/POS commands for 80 mm thermal printers (e.g. XPrinter XP-N160II).
 * Receipts are sent as a raster image (GS v 0) so any language and the logo
 * print the same on every printer, regardless of its built-in code pages.
 */

export const ESC = 0x1b;
export const GS = 0x1d;

export const PAPER = {
  /** 80 mm roll, 72 mm printable at 203 dpi. */
  80: { dots: 576 },
  /** 58 mm roll, 48 mm printable. */
  58: { dots: 384 },
} as const;
export type PaperWidth = keyof typeof PAPER;

export const init = () => [ESC, 0x40];
/** Feed n lines. */
export const feed = (n: number) => [ESC, 0x64, Math.max(0, Math.min(255, n))];
/** Feed to the cutter and do a partial cut. */
export const cut = () => [GS, 0x56, 66, 0];
/**
 * Open the cash drawer on connector pin 2 (the RJ11 port): pulse 50 ms on, 500 ms off.
 * ESC p m t1 t2 with t in 2 ms units.
 */
export const openDrawer = () => [ESC, 0x70, 0, 25, 250];

/**
 * GS v 0 raster, split into bands so printers with small buffers keep up.
 * `bits` is 1-bit packed, MSB first, 1 = black, `bytesPerRow` per row.
 */
export function raster(bits: Uint8Array, bytesPerRow: number, height: number, band = 128): number[] {
  if (bits.length !== bytesPerRow * height) throw new RangeError("Raster size mismatch");
  const out: number[] = [];
  for (let y = 0; y < height; y += band) {
    const h = Math.min(band, height - y);
    out.push(GS, 0x76, 0x30, 0, bytesPerRow & 0xff, bytesPerRow >> 8, h & 0xff, h >> 8);
    for (let i = y * bytesPerRow; i < (y + h) * bytesPerRow; i++) out.push(bits[i]);
  }
  return out;
}

export type PrintJob = { image?: { bits: Uint8Array; bytesPerRow: number; height: number }; cut?: boolean; drawer?: boolean };

/** Full job: reset, (image), feed + cut, (open drawer). */
export function buildJob(job: PrintJob): Uint8Array {
  const bytes: number[] = [...init()];
  if (job.image) bytes.push(...raster(job.image.bits, job.image.bytesPerRow, job.image.height), ...feed(4));
  if (job.cut ?? !!job.image) bytes.push(...cut());
  if (job.drawer) bytes.push(...openDrawer());
  return Uint8Array.from(bytes);
}

/**
 * RGBA pixels → 1-bit packed rows. Text is thresholded; when `dither` is set
 * (photos/logos) Floyd–Steinberg error diffusion keeps grey tones readable.
 */
export function toMonochrome(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number, opts: { threshold?: number; dither?: boolean } = {}) {
  const threshold = opts.threshold ?? 160;
  const bytesPerRow = Math.ceil(width / 8);
  const grey = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const a = rgba[i * 4 + 3] / 255;
    // Transparent counts as white paper.
    const lum = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
    grey[i] = lum * a + 255 * (1 - a);
  }
  const bits = new Uint8Array(bytesPerRow * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const old = grey[i];
      const black = old < threshold;
      if (black) bits[y * bytesPerRow + (x >> 3)] |= 0x80 >> (x & 7);
      if (opts.dither) {
        const err = old - (black ? 0 : 255);
        if (x + 1 < width) grey[i + 1] += (err * 7) / 16;
        if (y + 1 < height) {
          if (x > 0) grey[i + width - 1] += (err * 3) / 16;
          grey[i + width] += (err * 5) / 16;
          if (x + 1 < width) grey[i + width + 1] += err / 16;
        }
      }
    }
  }
  return { bits, bytesPerRow, height };
}

/** Inverse of `raster`, for tests and previews: ESC/POS bytes → list of 1-bit images. */
export function decodeRasters(bytes: Uint8Array): { bytesPerRow: number; height: number; bits: Uint8Array }[] {
  const out: { bytesPerRow: number; height: number; bits: Uint8Array }[] = [];
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] === GS && bytes[i + 1] === 0x76 && bytes[i + 2] === 0x30) {
      const bpr = bytes[i + 4] | (bytes[i + 5] << 8);
      const h = bytes[i + 6] | (bytes[i + 7] << 8);
      out.push({ bytesPerRow: bpr, height: h, bits: bytes.slice(i + 8, i + 8 + bpr * h) });
      i += 7 + bpr * h;
    }
  }
  return out;
}
