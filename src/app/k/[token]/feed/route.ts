import { NextResponse } from "next/server";
import { loadScreen, loadTickets } from "@/modules/kitchen/server";

/** Polled by the kitchen tablet every few seconds. */
export async function GET(_req: Request, ctx: RouteContext<"/k/[token]/feed">) {
  const screen = await loadScreen((await ctx.params).token);
  if (!screen) return NextResponse.json({ error: "notFound" }, { status: 404 });
  const tickets = await loadTickets(screen);
  return NextResponse.json({ tickets, serverTime: Date.now() }, { headers: { "Cache-Control": "no-store" } });
}
