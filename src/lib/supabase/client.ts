"use client";

import { createBrowserClient } from "@supabase/ssr";
import {
  createClient as createSupabaseJsClient,
  type SupabaseClient,
} from "@supabase/supabase-js";
import { getPasswordRecoveryRequestAuthOptions } from "@/features/auth/email-callback-flow.mjs";
import { getSupabasePublicConfig } from "@/lib/supabase/config";

let browserClient: SupabaseClient | undefined;

/** Create the normal PKCE browser client backed by the shared SSR cookie session. */
export function createClient(): SupabaseClient;
/** Create a one-shot, non-persisting client for a default Supabase recovery email. */
export function createClient(
  purpose: "password-recovery-request",
): SupabaseClient;
export function createClient(
  purpose: "application" | "password-recovery-request" = "application",
): SupabaseClient {
  if (purpose === "password-recovery-request") {
    const config = getSupabasePublicConfig();
    if (!config) {
      throw new Error("pixzer authentication is not configured yet.");
    }

    // Recovery links can be opened in another browser profile, where the
    // initiating PKCE verifier cannot exist. This client does not persist or
    // refresh a session; the fragment bridge verifies the invite and stores
    // the resulting session with the normal PKCE SSR cookie client.
    return createSupabaseJsClient(config.url, config.publishableKey, {
      auth: getPasswordRecoveryRequestAuthOptions(),
    });
  }

  if (browserClient) return browserClient;

  const config = getSupabasePublicConfig();
  if (!config) {
    throw new Error("pixzer authentication is not configured yet.");
  }

  browserClient = createBrowserClient(config.url, config.publishableKey, {
    // OAuth and ordinary sessions remain PKCE; fragment recovery sessions
    // are explicitly consumed by AuthFragmentBridge.
    auth: { flowType: "pkce", detectSessionInUrl: false },
  });

  return browserClient;
}
