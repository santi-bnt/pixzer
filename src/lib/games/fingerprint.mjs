import { md5 } from "@noble/hashes/legacy.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";

export async function fingerprintBlob(blob, onProgress = undefined, onChunk = undefined) {
  const md5Hash = md5.create();
  const shaHash = sha256.create();
  const chunkSize = 1024 * 1024;
  for (let offset = 0; offset < blob.size; offset += chunkSize) {
    const chunk = new Uint8Array(await blob.slice(offset, Math.min(blob.size, offset + chunkSize)).arrayBuffer());
    onChunk?.(chunk, offset);
    md5Hash.update(chunk);
    shaHash.update(chunk);
    onProgress?.(Math.min(100, Math.floor((offset + chunk.length) / blob.size * 100)));
  }
  return { md5: bytesToHex(md5Hash.digest()), sha256: bytesToHex(shaHash.digest()) };
}
