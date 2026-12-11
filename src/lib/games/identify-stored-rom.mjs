import { parseRomMetadata } from "./rom-metadata.mjs";

const SUPPORTED = new Set(["gb", "gbc", "gba", "nds", "n64"]);
const TITLE_CONTROL = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u;

/**
 * Work with two small, separately fetched Drive byte ranges rather than
 * allocating a buffer as large as a ROM's banner offset.
 */
export function identifyStoredRom(header, consoleType, banner = null) {
  if (!(header instanceof Uint8Array) || !SUPPORTED.has(consoleType)) return null;
  if (header.byteLength < (consoleType === "nds" ? 0x200 : consoleType === "gb" || consoleType === "gbc" ? 0x150 : consoleType === "gba" ? 0xc0 : 0x40)) return null;

  let input = header;
  if (consoleType === "nds" && banner instanceof Uint8Array && banner.length >= 0x840) {
    input = new Uint8Array(0x200 + banner.length);
    input.set(header.subarray(0, 0x200), 0);
    input.set(banner, 0x200);
    // The existing parser expects a contiguous ROM, so point its offset to
    // the small synthetic buffer containing the independently fetched banner.
    new DataView(input.buffer).setUint32(0x68, 0x200, true);
  }
  const metadata = parseRomMetadata(input, consoleType);
  if (metadata?.icon && /^0+$/.test(metadata.icon.tiles)) metadata.icon = null;
  return metadata;
}

export function preferredStoredRomTitle(metadata) {
  if (!metadata || typeof metadata !== "object") return null;
  const english = Array.isArray(metadata.bannerTitles)
    ? metadata.bannerTitles.find((entry) => entry?.language === "English" && typeof entry.title === "string")?.title
    : null;
  const otherBanner = Array.isArray(metadata.bannerTitles)
    ? metadata.bannerTitles.find((entry) => typeof entry?.title === "string")?.title
    : null;
  const candidates = [english, otherBanner, metadata.detectedTitle];
  for (const candidate of candidates) {
    if (typeof candidate !== "string") continue;
    const title = candidate.normalize("NFC").replace(/\s+/g, " ").trim();
    if (title.length >= 2 && title.length <= 160 && !TITLE_CONTROL.test(title) && !/^[0-9a-f]{32,64}$/i.test(title)) return title;
  }
  return null;
}

/** Only backfill old filename-based titles; never overwrite a custom title. */
export function shouldReplaceFilenameTitle(title, fileName) {
  if (typeof title !== "string" || typeof fileName !== "string") return false;
  const stem = fileName.replace(/\.[^.]+$/, "");
  return title.trim().toLowerCase() === stem.trim().toLowerCase();
}

/**
 * Recognize the old DS parser's exact title+publisher concatenation only when
 * both the stored parser output and the newly parsed banner corroborate it.
 * This is a proposal signal, never permission to silently rewrite a title.
 */
export function matchesLegacyConcatenatedPublisherTitle(currentTitle, previousMetadata, parsedMetadata) {
  if (typeof currentTitle !== "string" || !currentTitle ||
      !previousMetadata || typeof previousMetadata !== "object" ||
      !parsedMetadata || typeof parsedMetadata !== "object" ||
      !Array.isArray(previousMetadata.bannerTitles) || !Array.isArray(parsedMetadata.bannerTitles)) return false;
  const exactTitle = currentTitle.normalize("NFC").trim();
  const recordedOldTitle = previousMetadata.bannerTitles.some((entry) =>
    entry && typeof entry.title === "string" && entry.title.normalize("NFC").trim() === exactTitle);
  const proposal = previousMetadata.legacyTitleProposal;
  const priorProposalMatches = proposal && typeof proposal === "object" && proposal.previousTitle === exactTitle;
  if (!recordedOldTitle && !priorProposalMatches) return false;
  return parsedMetadata.bannerTitles.some((entry) =>
    entry && typeof entry.title === "string" && typeof entry.publisher === "string" &&
    `${entry.title}${entry.publisher}`.normalize("NFC").trim() === exactTitle &&
    entry.title.trim().length >= 2 && entry.publisher.trim().length >= 2);
}
