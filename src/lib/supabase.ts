import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let _client: SupabaseClient | null = null;

function readUrl() {
  return process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.VITE_SUPABASE_URL;
}
function readKey() {
  return process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
}

/** The publishable key is designed to ship in the browser. No secret belongs here. */
export function isSupabaseConfigured(): boolean {
  return Boolean(readUrl() && readKey());
}

export function getSupabase(): SupabaseClient | null {
  const url = readUrl();
  const key = readKey();
  if (!url || !key) {
    _client = null;
    return null;
  }
  if (_client) return _client;
  _client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return _client;
}

// Backward-compatible export (lazy getter). Prefer getSupabase()/isSupabaseConfigured().
export const supabase = new Proxy({} as SupabaseClient, {
  get(_target, prop) {
    const client = getSupabase();
    if (!client) throw new Error("Supabase is not configured.");
    const value = (client as any)[prop];
    return typeof value === "function" ? value.bind(client) : value;
  },
}) as SupabaseClient;
