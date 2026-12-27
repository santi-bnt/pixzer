/** Server-only transport for Supabase's non-JWT sb_secret API keys. */
export function createServerApiKeyFetch(fetchImplementation = globalThis.fetch) {
  return async (input, init) => {
    const headers = new Headers(init?.headers);
    headers.delete("authorization");
    headers.set("User-Agent", "pixzer-local-backend/1.0");
    return fetchImplementation(input, { ...init, headers });
  };
}
