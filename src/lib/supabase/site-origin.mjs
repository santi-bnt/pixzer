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

function parseConfiguredOrigin(value, nodeEnv) {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value);
    const isLocalHttp =
      url.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (
      url.username ||
      url.password ||
      (url.protocol !== "https:" && !(nodeEnv === "development" && isLocalHttp))
    ) {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

/** Vercel's branch URL is stable across deployments and is the Preview OAuth origin. */
export function resolvePixzerSiteOrigin(env = process.env) {
  if (env.VERCEL_ENV === "preview") {
    return parseHttpsOrigin(env.VERCEL_BRANCH_URL);
  }
  return (
    parseConfiguredOrigin(env.NEXT_PUBLIC_SITE_URL, env.NODE_ENV) ??
    (env.VERCEL_URL ? parseHttpsOrigin(env.VERCEL_URL) : null)
  );
}

/** Accept only the stable branch alias for Preview OAuth; deployment URLs are ephemeral. */
export function resolveSafePixzerRequestOrigin(originHeader, env = process.env) {
  const suppliedOrigin = parseHttpsOrigin(originHeader);
  if (!suppliedOrigin) {
    const local = parseConfiguredOrigin(originHeader, env.NODE_ENV);
    if (!local) return null;
    const configured = parseConfiguredOrigin(env.NEXT_PUBLIC_SITE_URL, env.NODE_ENV);
    return local === configured || (!configured && env.NODE_ENV === "development")
      ? local
      : null;
  }

  const configuredSiteOrigin = parseConfiguredOrigin(
    env.NEXT_PUBLIC_SITE_URL,
    env.NODE_ENV,
  );
  if (env.VERCEL_ENV === "preview") {
    const branchOrigin = parseHttpsOrigin(env.VERCEL_BRANCH_URL);
    return branchOrigin && suppliedOrigin === branchOrigin ? branchOrigin : null;
  }

  const deploymentOrigin = env.VERCEL_URL
    ? parseHttpsOrigin(env.VERCEL_URL)
    : null;
  return [configuredSiteOrigin, deploymentOrigin].includes(suppliedOrigin)
    ? suppliedOrigin
    : null;
}

/** Redirect a Vercel Preview request to the stable branch alias before auth cookies are set. */
export function getPreviewCanonicalUrl(requestUrl, env = process.env) {
  if (env.VERCEL_ENV !== "preview") return null;
  const canonicalOrigin = parseHttpsOrigin(env.VERCEL_BRANCH_URL);
  if (!canonicalOrigin) return null;
  try {
    const request = new URL(requestUrl);
    if (request.origin === canonicalOrigin) return null;
    return new URL(`${request.pathname}${request.search}`, canonicalOrigin).toString();
  } catch {
    return null;
  }
}
