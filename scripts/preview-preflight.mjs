import {
  getMissingSupabaseApiRoutes,
  isPreviewPullRequestCandidate,
  PREVIEW_PLAYER_ORIGIN,
  PREVIEW_SITE_ORIGIN,
  validatePreviewEnvironment,
} from "../src/lib/deployment/preview-contract.mjs";
import { createHash } from "node:crypto";
import { playerFrameSourcePolicy } from "../src/features/emulator/player-frame-policy.mjs";

const env = process.env;
if (env.VERCEL_ENV !== "preview") {
  console.log("Preview preflight skipped outside Vercel Preview.");
  process.exit(0);
}

if (isPreviewPullRequestCandidate(env)) {
  console.log(
    "Preview PR candidate build only: external OAuth, Drive, Picker, and player preflight runs on the stable integration branch; this deployment is not an authenticated readiness result.",
  );
  process.exit(0);
}

const errors = validatePreviewEnvironment(env);
if (errors.length) {
  console.error(`Preview preflight blocked: ${errors.join(", ")}.`);
  process.exit(1);
}

const supabaseUrl = env.NEXT_PUBLIC_PIXZER_TEST_SUPABASE_URL;
const supabaseKey = env.PIXZER_TEST_SUPABASE_SECRET_KEY;
const headers = {
  apikey: supabaseKey,
  authorization: `Bearer ${supabaseKey}`,
  "user-agent": "pixzer-preview-preflight/1.0",
};

try {
  const schemaResponse = await fetch(new URL("/rest/v1/", supabaseUrl), {
    headers,
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!schemaResponse.ok) {
    console.error(`Preview preflight blocked: test-supabase-schema-http-${schemaResponse.status}.`);
    process.exit(1);
  }
  const schema = await schemaResponse.json();
  const missingRoutes = getMissingSupabaseApiRoutes(schema);
  if (missingRoutes.length) {
    console.error(`Preview preflight blocked: test-supabase-migrations-pending (${missingRoutes.join(", ")}).`);
    process.exit(1);
  }

  const oauthSettingsResponse = await fetch(new URL("/auth/v1/settings", supabaseUrl), {
    headers: { apikey: env.NEXT_PUBLIC_PIXZER_TEST_SUPABASE_PUBLISHABLE_KEY },
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!oauthSettingsResponse.ok) {
    console.error(`Preview preflight blocked: test-supabase-auth-settings-http-${oauthSettingsResponse.status}.`);
    process.exit(1);
  }
  const authSettings = await oauthSettingsResponse.json();
  const googleEnabled =
    authSettings?.external?.google === true ||
    authSettings?.external?.google?.enabled === true;
  if (!googleEnabled) {
    console.error("Preview preflight blocked: google-oauth-not-enabled-in-test-project.");
    process.exit(1);
  }

  const challenge = createHash("sha256")
    .update("pixzer-preview-preflight")
    .digest("base64url");
  const authorizeUrl = new URL("/auth/v1/authorize", supabaseUrl);
  authorizeUrl.searchParams.set("provider", "google");
  authorizeUrl.searchParams.set(
    "redirect_to",
    `${env.NEXT_PUBLIC_SITE_URL}/auth/confirm`,
  );
  authorizeUrl.searchParams.set("code_challenge", challenge);
  authorizeUrl.searchParams.set("code_challenge_method", "s256");
  const redirectResponse = await fetch(authorizeUrl, {
    headers: { apikey: env.NEXT_PUBLIC_PIXZER_TEST_SUPABASE_PUBLISHABLE_KEY },
    redirect: "manual",
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  let redirectHost = "";
  try {
    redirectHost = new URL(redirectResponse.headers.get("location") ?? "").hostname;
  } catch {
    // A missing or malformed provider URL is treated as a configuration failure.
  }
  if (
    ![301, 302, 303, 307, 308].includes(redirectResponse.status) ||
    redirectHost !== "accounts.google.com"
  ) {
    console.error(
      `Preview preflight blocked: google-oauth-redirect-not-authorized (HTTP ${redirectResponse.status}).`,
    );
    process.exit(1);
  }

  const playerPolicy = playerFrameSourcePolicy(
    env.PIXZER_EMULATOR_PLAYER_ORIGIN,
    env.NODE_ENV,
    env.VERCEL_ENV,
    env.PIXZER_SAMEBOY_PLAYER_ORIGIN,
  );
  if (!playerPolicy.includes(PREVIEW_PLAYER_ORIGIN)) {
    console.error("Preview preflight blocked: app-frame-src-does-not-authorize-preview-player.");
    process.exit(1);
  }

  const playerFrameResponse = await fetch(
    new URL("/sameboy-frame.html", PREVIEW_PLAYER_ORIGIN),
    {
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    },
  );
  const frameAncestors = playerFrameResponse.headers.get("content-security-policy") ?? "";
  if (
    playerFrameResponse.status !== 200 ||
    !frameAncestors.includes(`frame-ancestors 'self' ${PREVIEW_SITE_ORIGIN}`)
  ) {
    console.error(
      `Preview preflight blocked: player-frame-http-${playerFrameResponse.status}-or-parent-csp-mismatch.`,
    );
    process.exit(1);
  }
} catch (error) {
  const errorName = error instanceof Error ? error.name : "UnknownError";
  console.error(`Preview preflight blocked: test-supabase-probe-${errorName}.`);
  process.exit(1);
}

console.log(
  "Preview preflight passed: stable branch/origin, isolated Supabase Test, OAuth provider, Drive/Picker config, player CSP origin, and required schema routes.",
);
