const cleanText = (bytes) => {
  const end = bytes.findIndex((byte) => byte === 0);
  return new TextDecoder("ascii").decode(end < 0 ? bytes : bytes.subarray(0, end))
    .replace(/[^\x20-\x7e]/g, "").replace(/\s+/g, " ").trim();
};

const cleanUtf16 = (bytes) => {
  // Nintendo DS banner titles may contain a line break before the publisher.
  // Keep that boundary until we can separate it; deleting control characters
  // first turns e.g. "Pokémon SoulSilver\nNintendo" into one false title.
  return new TextDecoder("utf-16le").decode(bytes)
    .replace(/\0.*$/su, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, "")
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .slice(0, 2);
};

const parseBannerText = (bytes) => {
  const [title = "", publisher = ""] = cleanUtf16(bytes);
  return { title: title.slice(0, 100), publisher: publisher.slice(0, 60) || null };
};

export function parseRomMetadata(bytes, consoleType) {
  if (!(bytes instanceof Uint8Array)) return null;
  const read = (start, length) => start >= 0 && start + length <= bytes.length
    ? bytes.subarray(start, start + length) : null;
  const text = (start, length) => { const field = read(start, length); return field ? cleanText(field) : ""; };
  const result = { detectedTitle: "", gameCode: null, region: null, version: null, bannerTitles: [], icon: null };

  if (consoleType === "gb" || consoleType === "gbc") {
    // CGB cartridges have an 11-byte title followed by the manufacturer code;
    // including those bytes makes the displayed title inaccurate.
    const colorHeader = bytes[0x143] === 0x80 || bytes[0x143] === 0xc0;
    result.detectedTitle = text(0x134, consoleType === "gbc" || colorHeader ? 11 : 16);
    result.gameCode = null;
    if (bytes[0x14a] === 0) result.region = "Japan";
    else if (bytes[0x14a] === 1) result.region = "International";
    if (Number.isInteger(bytes[0x14c])) result.version = String(bytes[0x14c]);
  } else if (consoleType === "gba") {
    result.detectedTitle = text(0xa0, 12);
    result.gameCode = text(0xac, 4) || null;
    result.region = ({ J: "Japan", E: "North America", P: "Europe", D: "Germany", F: "France", I: "Italy", S: "Spain" })[result.gameCode?.[3] ?? ""] ?? null;
    if (Number.isInteger(bytes[0xbc])) result.version = String(bytes[0xbc]);
  } else if (consoleType === "nds") {
    result.detectedTitle = text(0, 12);
    result.gameCode = text(0x0c, 4) || null;
    // DS product-code suffixes: E is North America, P Europe, J Japan.
    // Do not confuse E with the separate European language-specific codes.
    result.region = ({ J: "Japan", E: "North America", P: "Europe", D: "Germany", F: "France", I: "Italy", S: "Spain", K: "Korea", C: "China" })[result.gameCode?.[3] ?? ""] ?? null;
    if (Number.isInteger(bytes[0x1e])) result.version = String(bytes[0x1e]);
    if (bytes.length >= 0x6c) {
      const bannerOffset = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0x68, true);
      const version = read(bannerOffset, 2);
      const bannerLength = version ? new DataView(version.buffer, version.byteOffset, 2).getUint16(0, true) : 0;
      const banner = [0x1, 0x2, 0x3].includes(bannerLength) ? read(bannerOffset, bannerLength === 1 ? 0x840 : bannerLength === 2 ? 0x940 : 0xa40) : null;
      if (banner && bannerOffset >= 0x200) {
        const localized = ["Japanese", "English", "French", "German", "Italian", "Spanish", "Chinese", "Korean"];
        const languageCount = bannerLength === 1 ? 6 : bannerLength === 2 ? 7 : 8;
        for (let index = 0; index < languageCount; index++) {
          const parsed = parseBannerText(banner.subarray(0x240 + index * 0x100, 0x240 + index * 0x100 + 0x100));
          if (parsed.title && !result.bannerTitles.some((entry) => entry.title === parsed.title)) {
            result.bannerTitles.push({ language: localized[index], title: parsed.title, ...(parsed.publisher ? { publisher: parsed.publisher } : {}) });
          }
        }
        result.icon = { format: "nds-4bpp", tiles: toHex(banner.subarray(0x20, 0x220)), palette: toHex(banner.subarray(0x220, 0x240)) };
      }
    }
  } else if (consoleType === "n64") {
    const magic = [...bytes.subarray(0, 4)].map((part) => part.toString(16).padStart(2, "0")).join("");
    let normalized = bytes;
    if (magic === "37804012") {
      normalized = new Uint8Array(bytes.length);
      for (let i = 0; i + 1 < bytes.length; i += 2) { normalized[i] = bytes[i + 1]; normalized[i + 1] = bytes[i]; }
    } else if (magic === "40123780") {
      normalized = new Uint8Array(bytes.length);
      for (let i = 0; i + 3 < bytes.length; i += 4) normalized.set([bytes[i + 3], bytes[i + 2], bytes[i + 1], bytes[i]], i);
    }
    result.detectedTitle = cleanText(normalized.subarray(0x20, 0x34));
    result.gameCode = text(0x3c, 2) || null;
    const region = String.fromCharCode(normalized[0x3e] ?? 0);
    result.region = ({ J: "Japan", E: "North America", P: "Europe", D: "Germany", F: "France", I: "Italy", S: "Spain" })[region] ?? null;
    result.version = Number.isInteger(normalized[0x3f]) ? String(normalized[0x3f]) : null;
  } else return null;

  result.detectedTitle = result.detectedTitle.slice(0, 100);
  return result;
}

function toHex(bytes) {
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
}
