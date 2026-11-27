// Plain module (not "use client") so server code can validate sound ids.
export const SOUNDS = ["bell", "beep", "chime", "siren"] as const;
export type SoundId = (typeof SOUNDS)[number];

export function isSound(v: unknown): v is SoundId {
  return typeof v === "string" && (SOUNDS as readonly string[]).includes(v);
}
