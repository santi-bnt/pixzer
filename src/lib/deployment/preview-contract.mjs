export const PREVIEW_INTEGRATION_BRANCH = "codex/sameboy-preview-isolated-20261228";
export const PREVIEW_SITE_ORIGIN =
  "https://pixzer-git-codex-sameboy-preview-iso-d03ce3-santi-bnts-projects.vercel.app";
export const PREVIEW_SUPABASE_PROJECT_REF = "zkgvbxcanjuqbnvrnnmc";
export const PREVIEW_PLAYER_ORIGIN =
  "https://pixzer-player-origin-preview.vercel.app";

export function isPreviewPullRequestCandidate(env) {
  return (
    env.VERCEL_ENV === "preview" &&
    Boolean(env.VERCEL_GIT_PULL_REQUEST_ID?.trim()) &&
    env.VERCEL_GIT_COMMIT_REF !== PREVIEW_INTEGRATION_BRANCH
  );
}

export const REQUIRED_PREVIEW_RPC_NAMES = [
  "acquire_drive_upload_chunk_lease",
  "claim_expired_drive_upload_cleanup",
  "complete_drive_game_upload",
  "complete_game_upload",
  "complete_reconciled_drive_game_upload",
  "consume_drive_user_rate_limit",
  "defer_drive_upload_cleanup",
  "expire_game_upload",
  "register_imported_drive_game",
  "release_drive_upload_chunk_lease",
  "reserve_drive_game_upload",
  "reserve_drive_game_upload_with_hash",
  "reserve_game_upload",
  "resolve_drive_upload_cleanup",
];

export const REQUIRED_PREVIEW_TABLE_NAMES = [
  "drive_connections",
  "drive_upload_sessions",
  "drive_user_rate_limits",
  "games",
  "profiles",
  "saves",
  "upload_sessions",
];

function parseHttpsOrigin(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value.startsWith("https://") ? value : `https://${value}`);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    ) {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

function isExpectedTestProject(value) {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      url.hostname === `${PREVIEW_SUPABASE_PROJECT_REF}.supabase.co` &&
      url.pathname === "/" &&
      !url.search &&
      !url.hash
    );
  } catch {
    return false;
  }
}

export function validatePreviewEnvironment(env) {
  const errors = [];
  if (env.VERCEL_ENV !== "preview") return errors;

  if (env.VERCEL_GIT_COMMIT_REF !== PREVIEW_INTEGRATION_BRANCH) {
    errors.push("preview-integration-branch-mismatch");
  }
  if (parseHttpsOrigin(env.VERCEL_BRANCH_URL) !== PREVIEW_SITE_ORIGIN) {
    errors.push("preview-branch-url-mismatch");
  }
  if (parseHttpsOrigin(env.NEXT_PUBLIC_SITE_URL) !== PREVIEW_SITE_ORIGIN) {
    errors.push("preview-site-url-mismatch");
  }

  if (!isExpectedTestProject(env.NEXT_PUBLIC_PIXZER_TEST_SUPABASE_URL)) {
    errors.push("test-supabase-project-mismatch");
  }
  if (!env.NEXT_PUBLIC_PIXZER_TEST_SUPABASE_PUBLISHABLE_KEY?.trim()) {
    errors.push("test-supabase-publishable-key-missing");
  }
  if (!env.PIXZER_TEST_SUPABASE_SECRET_KEY?.trim()) {
    errors.push("test-supabase-server-key-missing");
  }
  if (
    env.NEXT_PUBLIC_SUPABASE_URL &&
    !isExpectedTestProject(env.NEXT_PUBLIC_SUPABASE_URL)
  ) {
    errors.push("production-supabase-url-in-preview-scope");
  }

  if (!env.GOOGLE_DRIVE_CLIENT_ID?.trim()) errors.push("drive-client-id-missing");
  if (!env.GOOGLE_DRIVE_CLIENT_SECRET?.trim()) errors.push("drive-client-secret-missing");
  const encryptionKey = env.GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY?.trim();
  if (!encryptionKey) {
    errors.push("drive-encryption-key-missing");
  } else {
    try {
      if (Buffer.from(encryptionKey, "base64").byteLength !== 32) {
        errors.push("drive-encryption-key-invalid");
      }
    } catch {
      errors.push("drive-encryption-key-invalid");
    }
  }
  if (env.PIXZER_GOOGLE_DRIVE_ENABLED !== "true") {
    errors.push("drive-disabled-in-preview");
  }
  if (env.PIXZER_GOOGLE_DRIVE_UPLOADS_ENABLED !== "true") {
    errors.push("drive-uploads-disabled-in-preview");
  }

  if (!env.GOOGLE_PICKER_API_KEY?.trim()) errors.push("google-picker-api-key-missing");
  if (!/^\d{1,24}$/u.test(env.GOOGLE_PICKER_APP_ID?.trim() ?? "")) {
    errors.push("google-picker-app-id-invalid-or-missing");
  }

  if (parseHttpsOrigin(env.PIXZER_EMULATOR_PLAYER_ORIGIN) !== PREVIEW_PLAYER_ORIGIN) {
    errors.push("preview-player-origin-mismatch");
  }

  return errors;
}

export function getMissingSupabaseApiRoutes(openApiDocument) {
  if (!openApiDocument || typeof openApiDocument !== "object") {
    return [...REQUIRED_PREVIEW_TABLE_NAMES, ...REQUIRED_PREVIEW_RPC_NAMES];
  }
  const paths = openApiDocument.paths;
  if (!paths || typeof paths !== "object") {
    return [...REQUIRED_PREVIEW_TABLE_NAMES, ...REQUIRED_PREVIEW_RPC_NAMES];
  }
  const missing = [];
  for (const table of REQUIRED_PREVIEW_TABLE_NAMES) {
    if (!Object.hasOwn(paths, `/${table}`)) missing.push(table);
  }
  for (const rpc of REQUIRED_PREVIEW_RPC_NAMES) {
    if (!Object.hasOwn(paths, `/rpc/${rpc}`)) missing.push(rpc);
  }
  return missing;
}
