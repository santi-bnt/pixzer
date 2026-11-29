import type { RomMetadata } from "./rom-metadata.mjs";

export type CommercialGameCandidate = {
  id: string;
  title: string;
  platforms: string[];
  releaseRegions: number[];
};

export function matchCommercialGame(
  metadata: RomMetadata | null,
  consoleType: string,
  candidates: CommercialGameCandidate[],
): CommercialGameCandidate | null;
