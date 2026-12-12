import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { deleteOldPickupReceipts } from "@/modules/pickup/cleanup";

/**
 * Daily housekeeping, called by Vercel Cron (vercel.json). Vercel sends
 * "Authorization: Bearer <CRON_SECRET>"; anyone else gets 401.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const got = Buffer.from(request.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  if (!secret || got.length !== want.length || !timingSafeEqual(got, want)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const receiptsDeleted = await deleteOldPickupReceipts();
    return NextResponse.json({ receiptsDeleted }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("cron cleanup failed", e);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
