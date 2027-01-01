const PLAYER_ORIGIN = "https://pixzer-player-origin.vercel.app";
const SAMEBOY_PRODUCTION_ORIGIN =
  "https://pixzer-sameboy-player-prod.vercel.app";
const PREVIEW_PLAYER_ORIGIN =
  "https://pixzer-player-origin-preview.vercel.app";
const LOCAL_PLAYER_ORIGINS = new Set([
  "http://localhost:3101",
  "http://127.0.0.1:3101",
]);

/** Return an exact trusted player origin for the app's frame-src policy. */
export function resolvePlayerFrameOrigin(
  configuredOrigin,
  nodeEnvironment,
  vercelEnvironment,
) {
  if (typeof configuredOrigin !== "string") return null;
  const value = configuredOrigin.trim();
  if (!value) return null;

  try {
    const parsed = new URL(value);
    if (
      parsed.username ||
      parsed.password ||
      parsed.pathname !== "/" ||
      parsed.search ||
      parsed.hash
    ) {
      return null;
    }

    if (parsed.origin === PLAYER_ORIGIN) return PLAYER_ORIGIN;
    if (
      vercelEnvironment === "production" &&
      parsed.origin === SAMEBOY_PRODUCTION_ORIGIN
    ) {
      return SAMEBOY_PRODUCTION_ORIGIN;
    }
    if (vercelEnvironment === "preview" && parsed.origin === PREVIEW_PLAYER_ORIGIN)
      return PREVIEW_PLAYER_ORIGIN;
    if (nodeEnvironment === "development" && LOCAL_PLAYER_ORIGINS.has(parsed.origin))
      return parsed.origin;
    return null;
  } catch {
    return null;
  }
}

export function playerFrameSourcePolicy(
  configuredOrigin,
  nodeEnvironment,
  vercelEnvironment,
  configuredSameBoyOrigin,
) {
  const configuredOrigins = [configuredOrigin, configuredSameBoyOrigin];
  if (vercelEnvironment === "production")
    configuredOrigins.push(SAMEBOY_PRODUCTION_ORIGIN);
  const trustedOrigins = configuredOrigins
    .map((origin) => resolvePlayerFrameOrigin(origin, nodeEnvironment, vercelEnvironment))
    .filter((origin, index, origins) => origin && origins.indexOf(origin) === index);
  return trustedOrigins.length > 0
    ? `frame-src 'self' ${trustedOrigins.join(" ")}`
    : "frame-src 'self'";
}
