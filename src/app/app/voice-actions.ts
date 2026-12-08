"use server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/modules/tenancy/data";

export type VoiceResult = { ok: true } | { ok: false; error: "invalid" | "failed" };

const input = z.object({
  businessId: z.uuid().nullable(),
  rating: z.number().int().min(1).max(5).nullable(),
  message: z.string().trim().min(1).max(1000),
  page: z.string().max(80).default(""),
});

/** "Tell AOMI": an owner's message to the AOMI team (what they like, what's missing or confusing). */
export async function sendAppFeedback(raw: z.input<typeof input>): Promise<VoiceResult> {
  const user = await getCurrentUser();
  const p = input.safeParse(raw);
  if (!user || !p.success) return { ok: false, error: "invalid" };
  const { error } = await (await createClient())!
    .from("app_feedback")
    .insert({ business_id: p.data.businessId, user_id: user.id, rating: p.data.rating, message: p.data.message, page: p.data.page });
  return error ? { ok: false, error: "failed" } : { ok: true };
}
