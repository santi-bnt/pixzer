const PLAYER_ORIGIN = "https://pixzer-player-origin.vercel.app";
const LOCAL_PLAYER_ORIGINS = new Set([
  "http://localhost:3101",
  "http://127.0.0.1:3101",
]);

/** Return an exact trusted player origin for the app's frame-src policy. */
export function resolvePlayerFrameOrigin(configuredOrigin, nodeEnvironment) {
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
    if (nodeEnvironment === "development" && LOCAL_PLAYER_ORIGINS.has(parsed.origin))
      return parsed.origin;
    return null;
  } catch {
    return null;
  }
}

export function playerFrameSourcePolicy(configuredOrigin, nodeEnvironment) {
  const trustedOrigin = resolvePlayerFrameOrigin(configuredOrigin, nodeEnvironment);
  return trustedOrigin ? `frame-src 'self' ${trustedOrigin}` : "frame-src 'self'";
}
