import { NextResponse } from "next/server";
import { loadMemberPickups } from "@/modules/pickup/data";
import { pickupContext } from "@/modules/pickup/session";

/** Polled by the member's phone: their pickups and where each one is. */
export async function GET(_request: Request, ctx: RouteContext<"/p/[outletId]/status">) {
  const { outletId } = await ctx.params;
  const p = await pickupContext(outletId);
  const pickups = p?.memberId ? await loadMemberPickups(p.memberId, p.outlet.outletId) : [];
  return NextResponse.json({ pickups }, { headers: { "Cache-Control": "no-store" } });
}
