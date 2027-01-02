import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { safeRedirectPath } from "@/lib/safe-redirect";
import {
  COMPARE_COOKIE,
  compareCookieOptions,
  previousGradeToken,
  REGRADE_COOKIE,
  REGRADE_COOKIE_OPTIONS,
} from "@/lib/grade-compare";

/**
 * Older re-grade links put the earlier grade's token in ?from=. Move it into a cookie before
 * the page, and its analytics, can see the address.
 */
function stripRegradeToken(request: NextRequest): NextResponse | null {
  const route = /^\/grade(?:\/([^/]+))?\/?$/.exec(request.nextUrl.pathname);
  const from = route && previousGradeToken(request.nextUrl.searchParams.get("from"));
  if (!from) return null;
  const url = request.nextUrl.clone();
  url.searchParams.delete("from");
  const response = NextResponse.redirect(url);
  const secure = url.protocol === "https:";
  const token = previousGradeToken(route[1]);
  if (!route[1]) response.cookies.set(REGRADE_COOKIE, from, { ...REGRADE_COOKIE_OPTIONS, secure });
  else if (token && token !== from) response.cookies.set(COMPARE_COOKIE, from, { ...compareCookieOptions(token), secure });
  return response;
}

export async function proxy(request: NextRequest) {
  const stripped = stripRegradeToken(request);
  if (stripped) return stripped;

  let supabaseResponse = NextResponse.next({ request });

  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    return supabaseResponse;
  }

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
          Object.entries(headers).forEach(([name, value]) =>
            supabaseResponse.headers.set(name, value)
          );
        },
      },
    }
  );

  const { data: { user } } = await supabase.auth.getUser();

  function redirectWithSession(url: URL): NextResponse {
    const response = NextResponse.redirect(url);
    supabaseResponse.cookies.getAll().forEach((cookie) => response.cookies.set(cookie));
    for (const name of ["cache-control", "pragma", "expires"]) {
      const value = supabaseResponse.headers.get(name);
      if (value) response.headers.set(name, value);
    }
    return response;
  }

  const isAppRoute = request.nextUrl.pathname.startsWith("/dashboard") ||
    request.nextUrl.pathname.startsWith("/projects") ||
    request.nextUrl.pathname.startsWith("/audits") ||
    request.nextUrl.pathname.startsWith("/settings") ||
    request.nextUrl.pathname.startsWith("/personas") ||
    request.nextUrl.pathname.startsWith("/waitlist");

  // /auth/update-password must stay reachable while authenticated: the password-reset
  // recovery link lands there with a live session, and Settings → Change password sends an
  // authed user there directly. /auth/callback must run to exchange the code — never bounce
  // either, or both the reset-completion and change-password flows dead-end to /dashboard.
  const isAuthRoute = request.nextUrl.pathname.startsWith("/auth") &&
    !request.nextUrl.pathname.startsWith("/auth/update-password") &&
    !request.nextUrl.pathname.startsWith("/auth/callback");

  if (isAppRoute && !user) {
    const url = request.nextUrl.clone();
    // Drop any query from the protected URL (e.g. ?error=agency from settings) so it
    // can't surface on login as a fake auth failure. Preserve the full path+search in
    // returnTo so the user still lands back with those params after sign-in.
    const returnTo = request.nextUrl.pathname + request.nextUrl.search;
    url.pathname = "/auth/login";
    url.search = "";
    url.searchParams.set("returnTo", returnTo);
    return redirectWithSession(url);
  }

  if (isAuthRoute && user) {
    // Already signed in — honor ?returnTo= / ?next= instead of always dumping to dashboard
    // (deep links and OAuth bounces that land on login while authed).
    const dest = safeRedirectPath(
      request.nextUrl.searchParams.get("next") ??
        request.nextUrl.searchParams.get("returnTo"),
    );
    return redirectWithSession(new URL(dest, request.url));
  }

  return supabaseResponse;
}

// Stripe and Resend webhooks, the health probe and the Sentry tunnel never need a session, so they skip the
// Supabase getUser() round trip. `(?:/|$)` keeps the exclusion to those exact path segments.
export const config = {
  matcher: [
    "/((?!_next/static|_next/image|ingest/|favicon.ico|api/stripe/webhook(?:/|$)|api/resend/webhook(?:/|$)|api/health(?:/|$)|monitoring(?:/|$)|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
