import { cookies } from "next/headers";
import { getServerSupabase } from "../lib/supabase/server";
import { devAuthEnabled } from "../lib/supabase/config";
import { getSql } from "./db";
import { ConfigError, HttpError } from "./errors";

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  provider: "google" | "apple" | "github" | "email" | "dev";
}

export const DEV_AUTH_COOKIE = "cf_dev_user";

/**
 * Who is signing in may be limited with COFOUNDER_ALLOWED_EMAILS, a comma list
 * of addresses and @domains. Without Stripe billing keep it set: the agent
 * spends from your Anthropic account. With Stripe the agent only runs on paid
 * credit, so it can be left empty.
 */
export function isEmailAllowed(email: string, raw = process.env.COFOUNDER_ALLOWED_EMAILS): boolean {
  const list = (raw ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (list.length === 0) return true;
  const address = email.trim().toLowerCase();
  const domain = address.slice(address.lastIndexOf("@"));
  return list.some((entry) => (entry.startsWith("@") ? entry === domain : entry === address));
}

function displayName(email: string, meta?: Record<string, unknown>) {
  const fromMeta = meta?.full_name ?? meta?.name;
  if (typeof fromMeta === "string" && fromMeta.trim()) return fromMeta.trim();
  const local = email.split("@")[0]?.replace(/[._-]+/g, " ").trim() || "Founder";
  return local.charAt(0).toUpperCase() + local.slice(1);
}

async function devSessionUser(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const email = cookieStore.get(DEV_AUTH_COOKIE)?.value?.trim().toLowerCase();
  if (!email) return null;
  const sql = getSql();
  // The local test database stands in for Supabase's auth.users table.
  const [existing] = await sql`select id from auth.users where email = ${email}`;
  const id = existing
    ? String(existing.id)
    : String((await sql`insert into auth.users (email) values (${email}) returning id`)[0].id);
  await sql`
    insert into profiles (id, email, name) values (${id}, ${email}, ${displayName(email)})
    on conflict (id) do nothing
  `;
  return { id, email, name: displayName(email), provider: "dev" };
}

export async function getSessionUser(): Promise<SessionUser | null> {
  if (devAuthEnabled()) {
    const dev = await devSessionUser();
    if (dev) return dev;
  }
  const supabase = await getServerSupabase();
  if (!supabase) {
    if (devAuthEnabled()) return null;
    throw new ConfigError(
      "Sign-in is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY."
    );
  }
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  const user = data.user;
  const email = user.email ?? "";
  const provider = (user.app_metadata?.provider as SessionUser["provider"]) ?? "email";
  return { id: user.id, email, name: displayName(email, user.user_metadata), provider };
}

/** The signed-in user, or a 401/403 error for the route to return. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw new HttpError(401, "Please sign in.", "unauthenticated");
  if (!isEmailAllowed(user.email)) {
    throw new HttpError(403, "This workspace is invite-only for now. Ask the owner to add your email.", "not_allowed");
  }
  return user;
}
