import { fetchDriveMedia } from "./download.mjs";

/** Read one small, provider-confirmed range. Never fall back to a full ROM response. */
export async function readDriveByteRange(fetcher, accessToken, fileId, start, end, totalBytes) {
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || !Number.isSafeInteger(totalBytes) ||
      start < 0 || end < start || end >= totalBytes || end - start + 1 > 4096) {
    throw new Error("drive-download-range-invalid");
  }

  const response = await fetchDriveMedia(fetcher, accessToken, fileId, `bytes=${start}-${end}`);
  if (response.status !== 206 || !response.body) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error("drive-download-partial-unavailable");
  }

  const range = response.headers.get("content-range");
  const match = range && /^bytes (\d+)-(\d+)\/(\d+)$/.exec(range);
  const expected = end - start + 1;
  const contentLength = response.headers.get("content-length");
  if (!match || Number(match[1]) !== start || Number(match[2]) !== end || Number(match[3]) !== totalBytes ||
      (contentLength !== null && (!/^\d+$/.test(contentLength) || Number(contentLength) !== expected))) {
    await response.body.cancel().catch(() => undefined);
    throw new Error("drive-download-partial-invalid");
  }

  const result = new Uint8Array(expected);
  const reader = response.body.getReader();
  let received = 0;
  let complete = false;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) { complete = true; break; }
      if (received + value.byteLength > expected) throw new Error("drive-download-partial-size-mismatch");
      result.set(value, received);
      received += value.byteLength;
    }
    if (received !== expected) throw new Error("drive-download-partial-size-mismatch");
    return result;
  } finally {
    if (!complete) await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
