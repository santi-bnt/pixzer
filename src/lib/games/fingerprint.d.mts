export function fingerprintBlob(blob: Blob, onProgress?: (percent: number) => void, onChunk?: (chunk: Uint8Array, offset: number) => void): Promise<{ md5: string; sha256: string }>;
