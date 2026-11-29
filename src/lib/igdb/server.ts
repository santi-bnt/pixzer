import "server-only";

type Token = { value: string; expiresAt: number };
type CoverResult = { id: string; title: string; platforms: string[]; releaseRegions: number[] };
let tokenCache: Token | null = null;

const platformIds: Record<string, number> = { n64: 4, nds: 20, gbc: 22, gba: 24, gb: 33 };

export function hasIgdbConfig(): boolean {
  return Boolean(process.env.IGDB_CLIENT_ID && process.env.IGDB_CLIENT_SECRET);
}

async function accessToken(): Promise<string | null> {
  const clientId = process.env.IGDB_CLIENT_ID;
  const clientSecret = process.env.IGDB_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;
  if (tokenCache && tokenCache.expiresAt > Date.now() + 60_000) return tokenCache.value;
  const endpoint = new URL("https://id.twitch.tv/oauth2/token");
  const response = await fetch(endpoint, {
    method: "POST", cache: "no-store", signal: AbortSignal.timeout(8_000),
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, grant_type: "client_credentials" }),
  });
  const value: unknown = await response.json().catch(() => null);
  if (!response.ok || !value || typeof value !== "object") return null;
  const token = value as Record<string, unknown>;
  if (typeof token.access_token !== "string" || typeof token.expires_in !== "number") return null;
  tokenCache = { value: token.access_token, expiresAt: Date.now() + token.expires_in * 1000 };
  return tokenCache.value;
}

export async function searchIgdbCovers(title: string, consoleType: keyof typeof platformIds): Promise<CoverResult[]> {
  const clientId = process.env.IGDB_CLIENT_ID;
  const token = await accessToken();
  if (!clientId || !token) return [];
  const escaped = title.replace(/\\/g, "\\\\").replace(/"/g, "\\\"").slice(0, 100);
  const response = await fetch("https://api.igdb.com/v4/games", {
    method: "POST", cache: "no-store", signal: AbortSignal.timeout(8_000),
    headers: { "Client-ID": clientId, Authorization: `Bearer ${token}`, "Content-Type": "text/plain" },
    body: `search "${escaped}"; fields name,cover.image_id,platforms.id,platforms.name,release_dates.region; where platforms = (${platformIds[consoleType]}) & cover.image_id != null; limit 10;`,
  });
  const value: unknown = await response.json().catch(() => null);
  if (!response.ok || !Array.isArray(value)) return [];
  return value.flatMap((entry): CoverResult[] => {
    if (!entry || typeof entry !== "object") return [];
    const game = entry as Record<string, unknown>;
    const cover = game.cover;
    const platforms = game.platforms;
    const releaseDates = game.release_dates;
    if (typeof game.name !== "string" || !cover || typeof cover !== "object" ||
        typeof (cover as Record<string, unknown>).image_id !== "string" || !Array.isArray(platforms)) return [];
    const platformNames = platforms.flatMap((platform) => platform && typeof platform === "object" && typeof (platform as Record<string, unknown>).name === "string"
      ? [(platform as Record<string, unknown>).name as string] : []);
    const releaseRegions = Array.isArray(releaseDates)
      ? releaseDates.flatMap((date) => date && typeof date === "object" && Number.isSafeInteger((date as Record<string, unknown>).region)
        ? [(date as Record<string, number>).region] : [])
      : [];
    return [{ id: (cover as Record<string, unknown>).image_id as string, title: game.name.slice(0, 160), platforms: platformNames, releaseRegions }];
  });
}
