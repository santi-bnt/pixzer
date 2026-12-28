const PLATFORM_NAMES = {
  gb: new Set(["game boy", "gameboy"]),
  gbc: new Set(["game boy color", "gameboy color"]),
  gba: new Set(["game boy advance", "gameboy advance"]),
  nds: new Set(["nintendo ds", "ds"]),
  n64: new Set(["nintendo 64", "n64"]),
};

const REGION_ID = {
  Europe: 1,
  "North America": 2,
  Japan: 5,
};

function normalizedTitle(value) {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/gi, "").toLowerCase().replace(/version$/, "");
}

/**
 * Only return a commercial candidate when title, console and known release
 * region all agree uniquely. Internal product codes are retained as evidence
 * in ROM metadata, but IGDB does not expose a cartridge product-code field.
 */
export function matchCommercialGame(metadata, consoleType, candidates) {
  if (!metadata || !Array.isArray(candidates) || !PLATFORM_NAMES[consoleType]) return null;
  const title = Array.isArray(metadata.bannerTitles)
    ? metadata.bannerTitles.find((entry) => entry?.language === "English")?.title ?? metadata.bannerTitles[0]?.title ?? metadata.detectedTitle
    : metadata.detectedTitle;
  const regionId = REGION_ID[metadata.region];
  if (title.length < 2 || !regionId || !/^[A-Z0-9]{4}$/.test(metadata.gameCode ?? "")) return null;
  const normalized = normalizedTitle(title);
  const matches = candidates.filter((candidate) => {
    if (!candidate || typeof candidate.title !== "string" || normalizedTitle(candidate.title) !== normalized) return false;
    if (!Array.isArray(candidate.platforms) || !candidate.platforms.some((platform) =>
      PLATFORM_NAMES[consoleType].has(platform.toLowerCase()))) return false;
    return Array.isArray(candidate.releaseRegions) && candidate.releaseRegions.includes(regionId);
  });
  return matches.length === 1 ? matches[0] : null;
}
