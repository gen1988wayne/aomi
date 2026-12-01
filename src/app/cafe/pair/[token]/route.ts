import { NextResponse, type NextRequest } from "next/server";
import { pairWithToken } from "@/modules/cafe/device";

/** Opening a tablet's pairing link (or scanning its QR) makes this browser that café tablet. */
export async function GET(req: NextRequest, ctx: RouteContext<"/cafe/pair/[token]">) {
  const { token } = await ctx.params;
  const d = await pairWithToken(token);
  return NextResponse.redirect(new URL(d ? "/cafe" : "/cafe?e=badLink", req.url));
}
