import { NextResponse, type NextRequest } from "next/server";
import { loadCustomerStatus } from "@/modules/ordering/public";

/** Polled by the customer's phone for live order status. */
export async function GET(request: NextRequest, ctx: RouteContext<"/t/[token]/status">) {
  const { token } = await ctx.params;
  const session = request.nextUrl.searchParams.get("s") ?? "";
  const status = await loadCustomerStatus(token, session);
  return NextResponse.json(status, { headers: { "Cache-Control": "no-store" } });
}
