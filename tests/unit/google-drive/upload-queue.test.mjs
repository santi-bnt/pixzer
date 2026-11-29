import assert from "node:assert/strict";
import { test } from "node:test";
import {
  driveFileIdentity,
  driveUploadQueueSummary,
  inspectDriveQueueFile,
  restoreDriveUploadQueue,
  runDriveQueueSequentially,
  serializeDriveUploadQueue,
} from "../../../src/lib/google-drive/upload-queue.mjs";

function item(id, overrides = {}) {
  return {
    id, identity: `${id}\u000010\u00001\u0000`, fileName: `${id}.gb`, sizeBytes: 10,
    lastModified: 1, relativePath: "", title: id, console: "gb", status: "pending",
    progress: 0, error: null, idempotencyKey: "12345678-1234-4234-8234-123456789abc",
    uploadId: null, gameId: null, intentStarted: false, file: { privateBytes: "must-not-persist" }, ...overrides,
  };
}

test("Drive batch recognizes supported systems and preserves invalid files as per-file errors", () => {
  for (const [name, console] of [["a.gb", "gb"], ["b.gbc", "gbc"], ["c.gba", "gba"], ["d.nds", "nds"], ["e.n64", "n64"], ["f.z64", "n64"], ["g.v64", "n64"]]) {
    assert.equal(inspectDriveQueueFile({ name, size: 10 }).console, console);
  }
  for (const name of ["archive.zip", "game.gb.exe", "../invalid.gba"]) {
    assert.ok(inspectDriveQueueFile({ name, size: 10 }).error);
  }
  assert.ok(inspectDriveQueueFile({ name: "too-large.nds", size: 900_000_001 }).error);
});

test("Drive queue file identity detects repeated selection without treating two paths as the same", () => {
  const first = { name: "game.gb", size: 10, lastModified: 12, webkitRelativePath: "games/game.gb" };
  assert.equal(driveFileIdentity(first), driveFileIdentity({ ...first }));
  assert.notEqual(driveFileIdentity(first), driveFileIdentity({ ...first, webkitRelativePath: "other/game.gb" }));
  assert.notEqual(driveFileIdentity(first), driveFileIdentity({ ...first, lastModified: 13 }));
});

test("queue persistence excludes file contents, blobs and provider capabilities; interrupted rows require reselection", () => {
  const uploading = item("resume", {
    status: "uploading", progress: 42, uploadId: "server-session-id", gameId: "game-id",
    intentStarted: true, file: new Blob(["sensitive file bytes"]),
  });
  const serialized = serializeDriveUploadQueue([uploading]);
  const raw = JSON.stringify(serialized);
  assert.doesNotMatch(raw, /sensitive file bytes|privateBytes|Blob|resumable_uri|access_token|refresh_token/i);
  assert.equal("file" in serialized[0], false);
  const restored = restoreDriveUploadQueue(serialized);
  assert.equal(restored[0].status, "error");
  assert.equal(restored[0].file, null);
  assert.equal(restored[0].uploadId, "server-session-id");
  assert.match(restored[0].error, /Re-select the same file/);
  assert.deepEqual(restoreDriveUploadQueue({ malformed: true }), []);
});

test("batch queue processes five files one at a time and continues after individual failure", async () => {
  const queue = ["a", "b", "c", "d", "e"].map((id) => item(id));
  const states = new Map(queue.map((entry) => [entry.id, entry.status]));
  let active = 0;
  let maximumActive = 0;
  const processed = [];
  await runDriveQueueSequentially(queue, async (entry) => {
    active++;
    maximumActive = Math.max(maximumActive, active);
    processed.push(entry.id);
    await new Promise((resolve) => setTimeout(resolve, 2));
    active--;
    return entry.id === "c" ? "error" : "completed";
  }, (id, status) => states.set(id, status));
  assert.deepEqual(processed, ["a", "b", "c", "d", "e"]);
  assert.equal(maximumActive, 1);
  assert.equal(states.get("c"), "error");
  assert.equal(states.get("e"), "completed");
});

test("cancelling a queued file while another is active prevents its upload", async () => {
  const queue = [item("active"), item("cancelled")];
  const states = new Map(queue.map((entry) => [entry.id, entry.status]));
  const processed = [];
  await runDriveQueueSequentially(queue, async (entry) => {
    processed.push(entry.id);
    if (entry.id === "active") states.set("cancelled", "cancelled");
    return "completed";
  }, (id, status) => states.set(id, status), (entry) => states.get(entry.id) === "pending");
  assert.deepEqual(processed, ["active"]);
  assert.equal(states.get("cancelled"), "cancelled");
});

test("overall batch progress is byte-weighted and counts terminal completions", () => {
  const result = driveUploadQueueSummary([
    item("small", { sizeBytes: 10, progress: 50 }),
    item("large", { sizeBytes: 90, status: "completed", progress: 100 }),
    item("failed", { status: "error" }),
    item("cancelled", { status: "cancelled" }),
  ]);
  assert.deepEqual(result, { completed: 1, failed: 1, cancelled: 1, total: 4, progress: 79 });
});
