import { NextResponse } from "next/server";
import { loadQueueBoard, loadQueueDisplay } from "@/modules/queue/data";

/** Polled by the queue display every few seconds. */
export async function GET(_request: Request, ctx: RouteContext<"/q/[token]/feed">) {
  const { token } = await ctx.params;
  const display = await loadQueueDisplay(token);
  if (!display) return NextResponse.json({ gone: true }, { status: 404, headers: { "Cache-Control": "no-store" } });
  return NextResponse.json(await loadQueueBoard(display), { headers: { "Cache-Control": "no-store" } });
}
