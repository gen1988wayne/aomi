import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/safe-next";

/** Email confirmation / magic link landing: exchange the code for a session. */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const code = url.searchParams.get("code");
  const next = safeNextPath(url.searchParams.get("next"), "/app");
  const supabase = await createClient();
  if (code && supabase) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(next, url.origin));
  }
  // An old or already-used reset link: offer to send a new one.
  if (next === "/reset-password") return NextResponse.redirect(new URL("/forgot?expired=1", url.origin));
  return NextResponse.redirect(new URL("/login", url.origin));
}
