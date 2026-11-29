import { parseRomMetadata } from "@/lib/games/rom-metadata.mjs";
import { fingerprintBlob } from "@/lib/games/fingerprint.mjs";

export type AnalyzedRomFile = {
  md5: string;
  sha256: string;
  metadata: NonNullable<ReturnType<typeof parseRomMetadata>>;
};

export async function analyzeRomFile(
  file: File,
  consoleType: "gb" | "gbc" | "gba" | "nds" | "n64",
  onProgress?: (percent: number) => void,
): Promise<AnalyzedRomFile> {
  const header = new Uint8Array(Math.min(file.size, 0x1000));
  const fingerprint = await fingerprintBlob(file, onProgress, (chunk, offset) => {
    if (offset < header.length) header.set(chunk.subarray(0, header.length - offset), offset);
  });
  const metadata = parseRomMetadata(header, consoleType);
  if (!metadata) throw new Error("unsupported-rom-format");
  return { ...fingerprint, metadata };
}
