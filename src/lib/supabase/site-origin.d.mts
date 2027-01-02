export function resolvePixzerSiteOrigin(env?: Record<string, string | undefined>): string | null;
export function resolveSafePixzerRequestOrigin(
  originHeader: string | null | undefined,
  env?: Record<string, string | undefined>,
): string | null;
export function getPreviewCanonicalUrl(
  requestUrl: string,
  env?: Record<string, string | undefined>,
): string | null;
