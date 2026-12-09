"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseConfig } from "./config";

let client: SupabaseClient | null = null;

export function getBrowserSupabase(): SupabaseClient | null {
  const config = supabaseConfig();
  if (!config) return null;
  client ??= createBrowserClient(config.url, config.key);
  return client;
}
