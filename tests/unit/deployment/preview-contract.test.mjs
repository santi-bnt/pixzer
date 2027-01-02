import assert from "node:assert/strict";
import test from "node:test";
import {
  PREVIEW_INTEGRATION_BRANCH,
  PREVIEW_PLAYER_ORIGIN,
  PREVIEW_SITE_ORIGIN,
  PREVIEW_SUPABASE_PROJECT_REF,
  REQUIRED_PREVIEW_RPC_NAMES,
  REQUIRED_PREVIEW_TABLE_NAMES,
  getMissingSupabaseApiRoutes,
  isPreviewPullRequestCandidate,
  validatePreviewEnvironment,
} from "../../../src/lib/deployment/preview-contract.mjs";

const previewEnv = {
  VERCEL_ENV: "preview",
  VERCEL_GIT_COMMIT_REF: PREVIEW_INTEGRATION_BRANCH,
  VERCEL_BRANCH_URL: new URL(PREVIEW_SITE_ORIGIN).host,
  NEXT_PUBLIC_SITE_URL: PREVIEW_SITE_ORIGIN,
  NEXT_PUBLIC_PIXZER_TEST_SUPABASE_URL:
    `https://${PREVIEW_SUPABASE_PROJECT_REF}.supabase.co`,
  NEXT_PUBLIC_PIXZER_TEST_SUPABASE_PUBLISHABLE_KEY: "publishable-test",
  PIXZER_TEST_SUPABASE_SECRET_KEY: "server-test-secret",
  GOOGLE_DRIVE_CLIENT_ID: "drive-test-client",
  GOOGLE_DRIVE_CLIENT_SECRET: "drive-test-secret",
  GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 5).toString("base64"),
  PIXZER_GOOGLE_DRIVE_ENABLED: "true",
  PIXZER_GOOGLE_DRIVE_UPLOADS_ENABLED: "true",
  GOOGLE_PICKER_API_KEY: "picker-api-key",
  GOOGLE_PICKER_APP_ID: "814317566427",
  PIXZER_EMULATOR_PLAYER_ORIGIN: PREVIEW_PLAYER_ORIGIN,
};

test("accepts the complete isolated Preview contract", () => {
  assert.deepEqual(validatePreviewEnvironment(previewEnv), []);
});

test("blocks wrong branches, stale origins, missing credentials, and wrong projects", () => {
  const errors = validatePreviewEnvironment({
    ...previewEnv,
    VERCEL_GIT_COMMIT_REF: "codex/google-drive-picker-import-20270101",
    VERCEL_BRANCH_URL: "pixzer-git-codex-google-drive-picker-import-20270101-santi-bnts-projects.vercel.app",
    NEXT_PUBLIC_SITE_URL: "https://pixzer.vercel.app",
    NEXT_PUBLIC_PIXZER_TEST_SUPABASE_URL: "https://production.supabase.co",
    NEXT_PUBLIC_SUPABASE_URL: "https://production.supabase.co",
    PIXZER_TEST_SUPABASE_SECRET_KEY: "",
    GOOGLE_PICKER_API_KEY: "",
    GOOGLE_PICKER_APP_ID: "not-a-project-number",
    PIXZER_EMULATOR_PLAYER_ORIGIN: "https://pixzer-player-origin-m64lr91tb.vercel.app",
  });
  assert.deepEqual(errors, [
    "preview-integration-branch-mismatch",
    "preview-branch-url-mismatch",
    "preview-site-url-mismatch",
    "test-supabase-project-mismatch",
    "test-supabase-server-key-missing",
    "production-supabase-url-in-preview-scope",
    "google-picker-api-key-missing",
    "google-picker-app-id-invalid-or-missing",
    "preview-player-origin-mismatch",
  ]);
});

test("does not block local, CI, or Production builds on Preview-only rules", () => {
  assert.deepEqual(validatePreviewEnvironment({ VERCEL_ENV: "production" }), []);
  assert.deepEqual(validatePreviewEnvironment({ NODE_ENV: "test" }), []);
});

test("marks feature-branch PR deployments as build candidates, not authenticated readiness", () => {
  assert.equal(
    isPreviewPullRequestCandidate({
      VERCEL_ENV: "preview",
      VERCEL_GIT_PULL_REQUEST_ID: "16",
      VERCEL_GIT_COMMIT_REF: "codex/google-drive-picker-import-20270101",
    }),
    true,
  );
  assert.equal(
    isPreviewPullRequestCandidate({
      ...previewEnv,
      VERCEL_GIT_PULL_REQUEST_ID: "16",
    }),
    false,
  );
  assert.equal(
    isPreviewPullRequestCandidate({
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "codex/google-drive-picker-import-20270101",
    }),
    false,
  );
});

test("detects tables and RPCs missing from the Supabase PostgREST schema", () => {
  const paths = Object.fromEntries(
    [
      ...REQUIRED_PREVIEW_TABLE_NAMES.map((name) => `/${name}`),
      ...REQUIRED_PREVIEW_RPC_NAMES.map((name) => `/rpc/${name}`),
    ].map((path) => [path, {}]),
  );
  assert.deepEqual(getMissingSupabaseApiRoutes({ paths }), []);
  assert.deepEqual(
    getMissingSupabaseApiRoutes({ paths: { "/games": {}, "/rpc/register_imported_drive_game": {} } }),
    REQUIRED_PREVIEW_TABLE_NAMES.filter((name) => name !== "games").concat(
      REQUIRED_PREVIEW_RPC_NAMES.filter((name) => name !== "register_imported_drive_game"),
    ),
  );
});
