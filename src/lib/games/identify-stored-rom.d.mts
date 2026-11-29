import type { RomMetadata } from "./rom-metadata.mjs";

export function identifyStoredRom(
  header: Uint8Array,
  consoleType: string,
  banner?: Uint8Array | null,
): RomMetadata | null;
export function preferredStoredRomTitle(metadata: RomMetadata | null): string | null;
export function shouldReplaceFilenameTitle(title: string, fileName: string): boolean;
export function matchesLegacyConcatenatedPublisherTitle(
  currentTitle: string,
  previousMetadata: RomMetadata | Record<string, unknown>,
  parsedMetadata: RomMetadata | Record<string, unknown>,
): boolean;
