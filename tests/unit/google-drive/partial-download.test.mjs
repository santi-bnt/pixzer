import assert from "node:assert/strict";
import { test } from "node:test";
import { readDriveByteRange } from "../../../src/lib/google-drive/partial-download.mjs";

test("partial Drive reads retain Range but never forward the bearer token through redirects", async () => {
  const calls = [];
  const bytes = await readDriveByteRange(async (url, init) => {
    calls.push({ url: String(url), headers: init.headers });
    return calls.length === 1
      ? new Response(null, { status: 302, headers: { Location: "https://drive.usercontent.google.com/download?opaque=1" } })
      : new Response("abcd", { status: 206, headers: { "Content-Range": "bytes 0-3/100" } });
  }, "private-token", "safe-id", 0, 3, 100);

  assert.deepEqual([...bytes], [97, 98, 99, 100]);
  assert.equal(calls[0].headers.Authorization, "Bearer private-token");
  assert.equal(calls[0].headers.Range, "bytes=0-3");
  assert.equal(calls[1].headers.Authorization, undefined);
  assert.equal(calls[1].headers.Range, "bytes=0-3");
});

test("partial reads reject full-body responses and incorrect content ranges", async () => {
  await assert.rejects(
    () => readDriveByteRange(async () => new Response("full file", { status: 200 }), "token", "file", 0, 3, 100),
    /partial-unavailable/,
  );
  await assert.rejects(
    () => readDriveByteRange(async () => new Response("abcd", { status: 206, headers: { "Content-Range": "bytes 4-7/100" } }), "token", "file", 0, 3, 100),
    /partial-invalid/,
  );
  await assert.rejects(
    () => readDriveByteRange(async () => new Response("abc", { status: 206, headers: { "Content-Range": "bytes 0-3/100" } }), "token", "file", 0, 3, 100),
    /partial-size-mismatch/,
  );
  await assert.rejects(
    () => readDriveByteRange(async () => new Response("abcde", { status: 206, headers: { "Content-Range": "bytes 0-3/100" } }), "token", "file", 0, 3, 100),
    /partial-size-mismatch/,
  );
});

test("partial reads reject unbounded or unsafe byte ranges before making a request", async () => {
  let called = false;
  const fetcher = async () => { called = true; return new Response(null); };
  await assert.rejects(() => readDriveByteRange(fetcher, "token", "file", 0, 4096, 10000), /range-invalid/);
  await assert.rejects(() => readDriveByteRange(fetcher, "token", "file", 0, 1, 1), /range-invalid/);
  assert.equal(called, false);
});
