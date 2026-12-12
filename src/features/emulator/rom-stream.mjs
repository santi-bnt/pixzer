/**
 * Collects an authenticated ROM response as a browser Blob without making a
 * second JavaScript-owned copy of every network chunk. A response is returned
 * only after the exact library size has arrived.
 */
export async function readExactRomBlob(response, expectedBytes, maximumBytes, onProgress = () => {}) {
  if (!response?.ok || !response.body || !Number.isSafeInteger(expectedBytes) || expectedBytes <= 0 ||
      !Number.isSafeInteger(maximumBytes) || maximumBytes <= 0 || expectedBytes > maximumBytes) {
    throw new Error("rom-load-failed");
  }

  const declaredLength = response.headers.get("content-length");
  if (declaredLength !== null && (!/^\d+$/.test(declaredLength) || Number(declaredLength) !== expectedBytes)) {
    throw new Error("rom-load-failed");
  }

  let received = 0;
  const exactStream = response.body.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      if (!(chunk instanceof Uint8Array) || chunk.byteLength === 0) return;
      received += chunk.byteLength;
      if (received > expectedBytes || received > maximumBytes) {
        controller.error(new Error("rom-load-failed"));
        return;
      }
      controller.enqueue(chunk);
      onProgress(Math.min(0.99, received / expectedBytes), received);
    },
    flush(controller) {
      if (received !== expectedBytes) controller.error(new Error("rom-load-failed"));
    },
  }));

  let blob;
  try {
    blob = await new Response(exactStream, { headers: { "content-type": "application/octet-stream" } }).blob();
  } catch {
    throw new Error("rom-load-failed");
  }
  if (received !== expectedBytes || blob.size !== expectedBytes) throw new Error("rom-load-failed");
  return blob;
}
