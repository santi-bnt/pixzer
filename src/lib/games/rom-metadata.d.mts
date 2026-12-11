export type RomMetadata = {
  detectedTitle: string;
  gameCode: string | null;
  region: string | null;
  version: string | null;
  bannerTitles: { language: string; title: string; publisher?: string }[];
  icon: { format: "nds-4bpp"; tiles: string; palette: string } | null;
};
export function parseRomMetadata(bytes: Uint8Array, consoleType: "gb" | "gbc" | "gba" | "nds" | "n64"): RomMetadata | null;
