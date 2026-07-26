import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";
import { DEFAULT_LOCALE, isUnlocalized, localeOf, negotiateLocale } from "@/i18n/config";

const LOCALE_COOKIE = "dex-locale";

// Session refresh and locale routing — nothing else lives here (and never anything TCP).
export default async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  // A path with no language in it is not a page yet: send it to one before doing any work.
  // The reader's own choice (the cookie the language switch sets) outranks the browser's
  // header, so switching language sticks when a bare URL is opened later.
  if (!isUnlocalized(pathname) && localeOf(pathname) === null) {
    const chosen = request.cookies.get(LOCALE_COOKIE)?.value;
    const locale =
      chosen === "es" || chosen === "en"
        ? chosen
        : negotiateLocale(request.headers.get("accept-language"));
    const url = request.nextUrl.clone();
    url.pathname = pathname === "/" ? `/${locale}` : `/${locale}${pathname}`;
    url.search = search;
    return NextResponse.redirect(url);
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL as string,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY as string,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          for (const { name, value } of cookiesToSet) {
            request.cookies.set(name, value);
          }
          response = NextResponse.next({ request });
          for (const { name, value, options } of cookiesToSet) {
            response.cookies.set(name, value, options);
          }
        },
      },
    },
  );

  // Refresh the session if needed; do not add logic between client creation and this call.
  await supabase.auth.getUser();

  // Remember the language actually being read, so a bare link lands there next time.
  response.cookies.set(LOCALE_COOKIE, localeOf(pathname) ?? DEFAULT_LOCALE, {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
  });

  return response;
}

export const config = {
  matcher: [
    // Everything except static assets and the public share routes (F3).
    "/((?!_next/static|_next/image|favicon.ico|share/).*)",
  ],
};
