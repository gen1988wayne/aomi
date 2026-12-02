"use client";
/**
 * Draw receipt lines onto a canvas at the printer's dot width and turn it
 * into a 1-bit raster. Text is thresholded (crisp); the logo is dithered.
 */
import { PAPER, toMonochrome, type PaperWidth } from "./escpos";
import type { Line } from "./layout";
import QRCode from "qrcode";

const FONT = `"Plus Jakarta Sans", "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif`;

function wrap(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  // Break on spaces; CJK text (no spaces) breaks per character.
  const tokens = /\s/.test(text) ? text.split(/(\s+)/) : [...text];
  const lines: string[] = [];
  let cur = "";
  for (const tok of tokens) {
    const next = cur + tok;
    if (ctx.measureText(next).width <= max || !cur) cur = next;
    else {
      lines.push(cur.trimEnd());
      cur = tok.trimStart();
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

async function loadLogo(url: string): Promise<HTMLImageElement | null> {
  return new Promise((res) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => res(img);
    img.onerror = () => res(null);
    img.src = url;
  });
}

export async function renderReceipt(lines: Line[], paper: PaperWidth, logoUrl: string | null) {
  const width = PAPER[paper].dots;
  const scale = width / 576;
  const size = { normal: Math.round(24 * scale), big: Math.round(30 * scale), note: Math.round(21 * scale) };
  const pad = Math.round(4 * scale);
  // First pass measures; second draws.
  const measure = document.createElement("canvas").getContext("2d")!;
  type Op = { y: number; draw: (ctx: CanvasRenderingContext2D) => void };
  const ops: Op[] = [];
  let y = 0;
  let logoBits: ReturnType<typeof toMonochrome> | null = null;

  for (const l of lines) {
    if (l.kind === "logo") {
      const img = logoUrl ? await loadLogo(logoUrl) : null;
      if (!img) continue;
      const maxW = Math.round(240 * scale);
      const maxH = Math.round(120 * scale);
      const s = Math.min(maxW / img.width, maxH / img.height, 1);
      const w = Math.round(img.width * s);
      const h = Math.round(img.height * s);
      const c = document.createElement("canvas");
      c.width = width;
      c.height = h + pad * 2;
      const lc = c.getContext("2d")!;
      lc.fillStyle = "#fff";
      lc.fillRect(0, 0, c.width, c.height);
      lc.drawImage(img, Math.round((width - w) / 2), pad, w, h);
      logoBits = toMonochrome(lc.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { dither: true });
      continue;
    }
    if (l.kind === "qr") {
      const m = QRCode.create(l.text, { errorCorrectionLevel: "M" }).modules;
      const quiet = 2;
      const cell = Math.max(2, Math.floor((width * (l.size ?? 0.6)) / (m.size + quiet * 2)));
      const total = cell * (m.size + quiet * 2);
      const x0 = Math.round((width - total) / 2) + cell * quiet;
      const y0 = y + cell * quiet;
      ops.push({
        y: y0,
        draw: (ctx) => {
          for (let r = 0; r < m.size; r++) for (let c = 0; c < m.size; c++) if (m.get(r, c)) ctx.fillRect(x0 + c * cell, y0 + r * cell, cell, cell);
        },
      });
      y += total;
      continue;
    }
    if (l.kind === "rule") {
      const yy = y + Math.round(10 * scale);
      ops.push({ y: yy, draw: (ctx) => { ctx.setLineDash([6 * scale, 5 * scale]); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(width, yy); ctx.stroke(); ctx.setLineDash([]); } });
      y += Math.round(20 * scale);
      continue;
    }
    const px = l.kind === "note" ? size.note : "big" in l && l.big ? size.big : size.normal;
    const weight = "bold" in l && l.bold ? 700 : 500;
    const font = `${weight} ${px}px ${FONT}`;
    measure.font = font;
    const lh = Math.round(px * 1.35);
    if (l.kind === "center" || l.kind === "note") {
      const indent = l.kind === "note" ? Math.round(28 * scale) : 0;
      for (const part of wrap(measure, l.text, width - indent)) {
        const yy = y + px;
        const center = l.kind === "center";
        ops.push({ y: yy, draw: (ctx) => { ctx.font = font; ctx.textAlign = center ? "center" : "left"; ctx.fillText(part, center ? width / 2 : indent, yy); } });
        y += lh;
      }
    } else {
      const rightW = measure.measureText(l.right).width;
      const leftLines = wrap(measure, l.left, width - rightW - Math.round(16 * scale));
      leftLines.forEach((part, i) => {
        const yy = y + px;
        ops.push({
          y: yy,
          draw: (ctx) => {
            ctx.font = font;
            ctx.textAlign = "left";
            ctx.fillText(part, 0, yy);
            if (i === 0) {
              ctx.textAlign = "right";
              ctx.fillText(l.right, width, yy);
            }
          },
        });
        y += lh;
      });
    }
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = Math.max(1, y + pad);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#000";
  ctx.strokeStyle = "#000";
  for (const op of ops) op.draw(ctx);
  const text = toMonochrome(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { threshold: 150 });
  if (!logoBits) return text;
  // Logo on top of the text image.
  const bits = new Uint8Array(logoBits.bits.length + text.bits.length);
  bits.set(logoBits.bits, 0);
  bits.set(text.bits, logoBits.bits.length);
  return { bits, bytesPerRow: text.bytesPerRow, height: logoBits.height + text.height };
}
