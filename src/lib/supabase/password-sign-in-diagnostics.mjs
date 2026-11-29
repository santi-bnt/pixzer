const projectHostSuffix = ".supabase.co";

function getPublicProjectReference(supabaseUrl) {
  if (typeof supabaseUrl !== "string" || !supabaseUrl) return null;

  try {
    const hostname = new URL(supabaseUrl).hostname;
    if (hostname === "localhost" || hostname === "127.0.0.1") return "local";
    if (!hostname.endsWith(projectHostSuffix)) return null;

    const projectReference = hostname.slice(0, -projectHostSuffix.length);
    return /^[a-z0-9-]+$/i.test(projectReference) ? projectReference : null;
  } catch {
    return null;
  }
}

function getSafeErrorCode(errorCode) {
  return typeof errorCode === "string" && /^[a-z0-9_-]{1,64}$/i.test(errorCode)
    ? errorCode
    : null;
}

/** Return only non-sensitive diagnostics, and only for a Vercel Preview. */
export function buildPasswordSignInDiagnostic({
  vercelEnv,
  stage,
  supabaseUrl,
  hasSupabaseUrl,
  hasPublishableKey,
  errorCode,
}) {
  if (vercelEnv !== "preview") return null;

  return {
    stage,
    errorCode: getSafeErrorCode(errorCode),
    projectReference: getPublicProjectReference(supabaseUrl),
    configuration: {
      supabaseUrlPresent: Boolean(hasSupabaseUrl),
      supabasePublishableKeyPresent: Boolean(hasPublishableKey),
    },
  };
}
