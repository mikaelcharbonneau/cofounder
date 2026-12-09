/** Public Supabase settings, safe to ship to the browser. */
export function supabaseConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return url && key ? { url, key } : null;
}

/**
 * OAuth buttons to show on the login page, from NEXT_PUBLIC_OAUTH_PROVIDERS
 * (e.g. "google,github"). None by default: list a provider only once it is
 * enabled in Supabase › Authentication › Providers, or its button fails.
 */
export function oauthProviders(): ("google" | "apple" | "github")[] {
  const raw = process.env.NEXT_PUBLIC_OAUTH_PROVIDERS ?? "";
  return raw
    .split(",")
    .map((p) => p.trim().toLowerCase())
    .filter((p): p is "google" | "apple" | "github" => p === "google" || p === "apple" || p === "github");
}

/** Dev-only sign-in that skips Supabase Auth, for local work against a local database. */
export function devAuthEnabled() {
  return process.env.NODE_ENV !== "production" && process.env.NEXT_PUBLIC_COFOUNDER_DEV_AUTH === "1";
}
