"use server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { COMMENT_MAX } from "@/modules/feedback/feedback";
import { loadFeedbackOutlet } from "@/modules/feedback/data";
import { sessionBill } from "@/modules/ordering/public";
import { allowRateForIp } from "@/modules/security/rate-limit";
import { isLikelyBot } from "@/modules/security/bot-check";

export type FeedbackResult = { ok: true; id: string } | { ok: false; error: "invalid" | "off" | "tooMany" | "robot" | "failed" };

const input = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().max(COMMENT_MAX).default(""),
  contact: z.string().max(80).default(""),
  /** From the table QR page: the table's token and this phone's session (finds the paid bill). */
  token: z.string().max(60).optional(),
  session: z.string().max(60).optional(),
});

/** Save (or update) a customer's rating. A table rating is tied to the bill they paid. */
export async function submitFeedback(outletId: string, raw: z.input<typeof input>): Promise<FeedbackResult> {
  const p = input.safeParse(raw);
  if (!p.success) return { ok: false, error: "invalid" };
  const outlet = await loadFeedbackOutlet(outletId);
  const db = createAdminClient();
  if (!outlet || !db) return { ok: false, error: "off" };
  if (await isLikelyBot()) return { ok: false, error: "robot" };
  if (!(await allowRateForIp("feedbackIp"))) return { ok: false, error: "tooMany" };
  const table = p.data.token && p.data.session ? await sessionBill(p.data.token, p.data.session) : null;
  const fromTable = table && table.outletId === outlet.id ? table : null;
  const { data, error } = await db.rpc("submit_feedback", {
    p_outlet: outlet.id,
    p_bill: fromTable?.billId ?? null,
    p_table_label: fromTable?.tableLabel ?? null,
    p_rating: p.data.rating,
    p_comment: p.data.comment,
    p_contact: p.data.contact,
    p_source: fromTable ? "table" : "link",
  });
  if (error) return { ok: false, error: error.hint === "rate" ? "tooMany" : "failed" };
  return { ok: true, id: data as string };
}

/** The customer tapped "Review on Google" (so the owner sees how many went). */
export async function markGoogleOpened(outletId: string, feedbackId: string): Promise<void> {
  if (!z.uuid().safeParse(feedbackId).success || !z.uuid().safeParse(outletId).success) return;
  await createAdminClient()?.from("feedback").update({ opened_google: true }).eq("id", feedbackId).eq("outlet_id", outletId);
}
