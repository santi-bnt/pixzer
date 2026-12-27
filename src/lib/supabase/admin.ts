import "server-only";

import { createClient } from "@supabase/supabase-js";
import { getSupabasePublicConfig } from "@/lib/supabase/config";
import { resolveSupabaseSecretKey } from "@/lib/supabase/server-environment.mjs";
import { createServerApiKeyFetch } from "@/lib/supabase/server-api-key-fetch.mjs";

function getSupabaseSecretKey(): string | undefined {
  return resolveSupabaseSecretKey(
    {
      PIXZER_TEST_SUPABASE_SECRET_KEY:
        process.env.PIXZER_TEST_SUPABASE_SECRET_KEY,
      SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY,
    },
    process.env.NODE_ENV,
    process.env.VERCEL_ENV,
  );
}

/** Server-only client for the narrowly granted upload RPCs. Never pass to a client component. */
export function createPrivilegedSupabaseClient() {
  const config = getSupabasePublicConfig();
  const secretKey = getSupabaseSecretKey();
  if (!config || !secretKey) return null;

  return createClient(config.url, secretKey, {
    global: { fetch: createServerApiKeyFetch() },
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false,
    },
  });
}

export function hasPrivilegedSupabaseConfig(): boolean {
  return Boolean(
    getSupabasePublicConfig() && getSupabaseSecretKey(),
  );
}
