import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

let clientInstance: SupabaseClient | null = null;

/**
 * Stored Supabase session, as GoTrue should read it.
 *
 * The access token lasts `jwt_expiry` (1 hour). GoTrue refreshes it about 90
 * seconds before `expires_at`, while the tab is visible, and again when the
 * tab returns. The refresh token is what keeps an active person signed in.
 *
 * Do not rewrite `expires_at` from `Date.now() - iat`. That difference is the
 * token's age once the device clock matches the server, and it passes 30
 * seconds almost immediately. Adding it made every read look like a brand-new
 * hour, so the client never refreshed and the hour-long JWT became a logout.
 * A device clock that is merely ahead refreshes early; the refreshed session
 * stores `expires_at` from the device clock and does not need a read-time fix.
 */
export function normalizeSessionSkew(jsonStr: string | null): string | null {
  return jsonStr;
}

export function getBrowserSupabaseClient(): SupabaseClient {
  if (clientInstance) return clientInstance;

  const client = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  );

  // Read the cookie session through normalizeSessionSkew so expiry stays the
  // real access-token deadline. See that function for why this must not shift.
  // `storage` is protected on the auth client, so the read goes through unknown.
  const storage = (client.auth as unknown as {
    storage?: { getItem?: (key: string) => unknown };
  }).storage;
  if (storage?.getItem) {
    const originalGetItem = storage.getItem.bind(storage);
    storage.getItem = async (key: string) => {
      const raw = await originalGetItem(key);
      if (typeof raw !== "string") return raw;
      return normalizeSessionSkew(raw);
    };
  }

  clientInstance = client;
  return clientInstance;
}
