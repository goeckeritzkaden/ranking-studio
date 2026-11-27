import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const PUBLIC = ["/login", "/auth/callback"];

/** Refresh the Supabase session cookie and gate pages behind sign-in. */
export async function middleware(req: NextRequest) {
  const local = (process.env.DATA_BACKEND || (SUPABASE_URL ? "supabase" : "local")) === "local";
  if (local || !SUPABASE_URL || !SUPABASE_ANON) return NextResponse.next();
  let res = NextResponse.next({ request: req });
  const sb = createServerClient(SUPABASE_URL, SUPABASE_ANON, {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => req.cookies.set(name, value));
        res = NextResponse.next({ request: req });
        list.forEach(({ name, value, options }) => res.cookies.set(name, value, options));
      },
    },
  });
  const { data } = await sb.auth.getUser();
  const path = req.nextUrl.pathname;
  if (!data.user && !PUBLIC.some((p) => path.startsWith(p)) && !path.startsWith("/api/")) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", path);
    return NextResponse.redirect(url);
  }
  return res;
}

export const config = {
  // api/upload and api/media are excluded: middleware buffers request bodies
  // (10 MB cap) which would truncate video uploads. Those routes authenticate
  // themselves.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|fonts/|sfx/|api/upload|api/media|.*\\.(?:png|jpg|svg|woff2|wav)$).*)"],
};
