import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { supabaseEnv } from "@/lib/supabase/env";
import { buildCsp, makeNonce } from "@/modules/security/headers";
import { LOCALE_COOKIE } from "@/modules/i18n/config";
import { LOCALE_HEADER, parseLocalizedPath } from "@/modules/i18n/site-urls";

// /crew pages send signed-out visitors to the crew login themselves.
const SIGNED_IN_ONLY = ["/app", "/portal", "/onboarding"];

/**
 * Sets a per-request Content-Security-Policy (Next.js reads the nonce from the
 * request header and puts it on its own scripts), refreshes the Supabase
 * session cookie and keeps signed-out users off owner pages.
 */
export async function proxy(request: NextRequest) {
  const csp = buildCsp({
    nonce: makeNonce(),
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
    dev: process.env.NODE_ENV === "development",
  });
  request.headers.set("content-security-policy", csp);
  const withCsp = (res: NextResponse) => {
    res.headers.set("Content-Security-Policy", csp);
    return res;
  };
  // /ms, /zh, /ms/privacy …: show the normal public page in that language
  // (its own address, so search engines index every language) and remember
  // the choice for the rest of the site. These pages need no session.
  const localized = parseLocalizedPath(request.nextUrl.pathname);
  if (localized) {
    const url = request.nextUrl.clone();
    url.pathname = localized.page;
    const headers = new Headers(request.headers);
    headers.set(LOCALE_HEADER, localized.locale);
    const res = NextResponse.rewrite(url, { request: { headers } });
    res.cookies.set(LOCALE_COOKIE, localized.locale, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
    return withCsp(res);
  }

  const env = supabaseEnv();
  if (!env) return withCsp(NextResponse.next({ request }));

  let response = NextResponse.next({ request });
  const supabase = createServerClient(env.url, env.key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list, headers) => {
        for (const { name, value } of list) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of list) response.cookies.set(name, value, options);
        for (const [k, v] of Object.entries(headers ?? {})) response.headers.set(k, v);
      },
    },
  });

  // Validates the JWT; do not put code between client creation and this call.
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);

  const path = request.nextUrl.pathname;
  if (!signedIn && SIGNED_IN_ONLY.some((p) => path === p || path.startsWith(p + "/"))) {
    const url = request.nextUrl.clone();
    // A paired café tablet goes back to its staff screen; everyone else to the owner login.
    if (path.startsWith("/app") && request.cookies.get("aomi_cafe")) {
      url.pathname = "/cafe";
      url.search = "";
      return NextResponse.redirect(url);
    }
    url.pathname = "/login";
    url.search = `?next=${encodeURIComponent(path)}`;
    return withCsp(NextResponse.redirect(url));
  }
  return withCsp(response);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|json|txt)$).*)"],
};
