/** Public Supabase settings, safe to ship to the browser. */
export function supabaseConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return url && key ? { url, key } : null;
}

/** OAuth buttons to show on the login page. Each must be enabled in Supabase › Auth › Providers. */
export function oauthProviders(): ("google" | "apple" | "github")[] {
  const raw = process.env.NEXT_PUBLIC_OAUTH_PROVIDERS ?? "google,apple,github";
  return raw
    .split(",")
    .map((p) => p.trim().toLowerCase())
    .filter((p): p is "google" | "apple" | "github" => p === "google" || p === "apple" || p === "github");
}

/** Dev-only sign-in that skips Supabase Auth, for local work against a local database. */
export function devAuthEnabled() {
  return process.env.NODE_ENV !== "production" && process.env.NEXT_PUBLIC_COFOUNDER_DEV_AUTH === "1";
}
