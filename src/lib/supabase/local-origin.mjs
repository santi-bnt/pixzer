const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Return the configured local origin when a development request uses an alias. */
export function getCanonicalLocalOrigin(requestUrl, configuredSiteUrl, nodeEnv) {
  if (nodeEnv !== "development" || !configuredSiteUrl) return null;

  try {
    const request = new URL(requestUrl);
    const configured = new URL(configuredSiteUrl);
    const isLocalHttp = (url) =>
      url.protocol === "http:" && localHosts.has(url.hostname);

    if (!isLocalHttp(request) || !isLocalHttp(configured)) return null;
    return request.origin === configured.origin ? null : configured.origin;
  } catch {
    return null;
  }
}
