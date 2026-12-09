import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const PUBLIC_PATHS = ["/os/login", "/os/auth"];

/**
 * Keeps the Supabase session cookie fresh and sends signed-out visitors to the
 * login page. This is an optimistic check for navigation only: every API route
 * verifies the user again before touching data.
 */
export async function proxy(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const devAuth =
    process.env.NODE_ENV !== "production" && process.env.NEXT_PUBLIC_COFOUNDER_DEV_AUTH === "1";

  let response = NextResponse.next({ request });
  let signedIn = devAuth && Boolean(request.cookies.get("cf_dev_user")?.value);

  if (url && key && !signedIn) {
    const supabase = createServerClient(url, key, {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (toSet) => {
          for (const { name, value } of toSet) request.cookies.set(name, value);
          response = NextResponse.next({ request });
          for (const { name, value, options } of toSet) response.cookies.set(name, value, options);
        },
      },
    });
    const { data } = await supabase.auth.getClaims();
    signedIn = Boolean(data?.claims?.sub);
  }

  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC_PATHS.some((p) => path === p || path.startsWith(`${p}/`));
  if (!signedIn && !isPublic && path.startsWith("/os")) {
    const login = request.nextUrl.clone();
    login.pathname = "/os/login";
    login.search = "";
    login.searchParams.set("next", path + request.nextUrl.search);
    return NextResponse.redirect(login);
  }
  return response;
}

export const config = {
  matcher: ["/os/:path*"],
};
