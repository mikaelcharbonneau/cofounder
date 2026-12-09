import { NextResponse, type NextRequest } from "next/server";
import { getServerSupabase } from "../../../../lib/supabase/server";

/** Where Google, Apple and GitHub sign-in return to: swap the one-time code for a session. */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const code = url.searchParams.get("code");
  const next = url.searchParams.get("next");
  // Only same-site paths, so the callback can't be used to redirect elsewhere.
  const destination = next && /^\/(?![/\\])/.test(next) ? next : "/os";

  if (code) {
    const supabase = await getServerSupabase();
    const { error } = supabase ? await supabase.auth.exchangeCodeForSession(code) : { error: new Error("not configured") };
    const target = new URL(destination, url.origin);
    if (!error) return NextResponse.redirect(target.origin === url.origin ? target : new URL("/os", url.origin));
  }
  const failed = new URL("/os/login", url.origin);
  failed.searchParams.set("error", url.searchParams.get("error_description") ?? "Sign-in didn't complete. Try again.");
  return NextResponse.redirect(failed);
}
