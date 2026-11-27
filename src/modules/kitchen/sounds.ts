"use client";
/** Kitchen alert sounds, generated with Web Audio (no files to download). Loud on purpose. */

import type { SoundId } from "./sound-ids";
export { SOUNDS, isSound, type SoundId } from "./sound-ids";

let ctx: AudioContext | null = null;

/** Must be called from a tap first (browsers block sound until then). */
export function unlockAudio(): void {
  ctx ??= new AudioContext();
  if (ctx.state === "suspended") void ctx.resume();
}

const PATTERNS: Record<SoundId, { type: OscillatorType; notes: [freq: number, start: number, len: number][] }> = {
  bell: { type: "triangle", notes: [[1318, 0, 0.5], [988, 0.25, 0.6], [1318, 0.9, 0.5], [988, 1.15, 0.6]] },
  beep: { type: "square", notes: [[880, 0, 0.28], [880, 0.35, 0.28], [880, 0.7, 0.28]] },
  chime: { type: "sine", notes: [[784, 0, 0.4], [988, 0.2, 0.4], [1175, 0.4, 0.6]] },
  siren: { type: "sawtooth", notes: [[700, 0, 0.35], [1000, 0.35, 0.35], [700, 0.7, 0.35], [1000, 1.05, 0.35]] },
};

export function playSound(id: SoundId): void {
  if (!ctx) unlockAudio();
  const c = ctx!;
  const p = PATTERNS[id] ?? PATTERNS.bell;
  for (const [freq, start, len] of p.notes) {
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = p.type;
    o.frequency.value = freq;
    const t0 = c.currentTime + start;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.6, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
    o.connect(g).connect(c.destination);
    o.start(t0);
    o.stop(t0 + len + 0.05);
  }
}
