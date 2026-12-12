import test from "node:test";
import assert from "node:assert/strict";
import { readExactRomBlob } from "../../../src/features/emulator/rom-stream.mjs";

function responseFromChunks(chunks, options = {}) {
  const body = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new Uint8Array(chunk));
      if (options.error) controller.error(new Error("network interrupted"));
      else controller.close();
    },
  });
  return new Response(body, {
    status: options.status ?? 200,
    headers: options.contentLength ? { "content-length": String(options.contentLength) } : {},
  });
}

test("collects multi-chunk downloads and reports bounded progress", async () => {
  const progress = [];
  const received = [];
  const blob = await readExactRomBlob(responseFromChunks([[1, 2], [3, 4, 5]]), 5, 10, (value, bytes) => {
    progress.push(value);
    received.push(bytes);
  });
  assert.deepEqual([...new Uint8Array(await blob.arrayBuffer())], [1, 2, 3, 4, 5]);
  assert.equal(progress.at(-1), 0.99);
  assert.deepEqual(received, [2, 5]);
  assert.ok(progress.every((value) => value >= 0 && value <= 0.99));
});

test("rejects short, oversized, failed, and wrongly declared downloads", async () => {
  await assert.rejects(readExactRomBlob(responseFromChunks([[1, 2]]), 3, 10), /rom-load-failed/);
  await assert.rejects(readExactRomBlob(responseFromChunks([[1, 2, 3, 4]]), 3, 10), /rom-load-failed/);
  await assert.rejects(readExactRomBlob(responseFromChunks([[1, 2]], { contentLength: 1 }), 2, 10), /rom-load-failed/);
  await assert.rejects(readExactRomBlob(responseFromChunks([[1, 2]], { error: true }), 2, 10), /rom-load-failed/);
  await assert.rejects(readExactRomBlob(responseFromChunks([[1]], { status: 502 }), 1, 10), /rom-load-failed/);
});

test("refuses an expected size above the browser's configured cap", async () => {
  await assert.rejects(readExactRomBlob(responseFromChunks([[1]]), 11, 10), /rom-load-failed/);
});
