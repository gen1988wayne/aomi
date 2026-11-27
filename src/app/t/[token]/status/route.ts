import { NextResponse, type NextRequest } from "next/server";
import { loadCustomerOrders } from "@/modules/ordering/public";

/** Polled by the customer's phone for live order status. */
export async function GET(request: NextRequest, ctx: RouteContext<"/t/[token]/status">) {
  const { token } = await ctx.params;
  const session = request.nextUrl.searchParams.get("s") ?? "";
  const orders = await loadCustomerOrders(token, session);
  return NextResponse.json({ orders }, { headers: { "Cache-Control": "no-store" } });
}
