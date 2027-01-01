import test from "node:test";
import assert from "node:assert/strict";
import {
  PLAYER_MAX_SAVE_BYTES,
  parsePlayerFrameMessage,
  resolvePlayerOrigin,
} from "../../../src/features/emulator/console-player-protocol.mjs";

test("accepts only known player messages with the active nonce", () => {
  assert.deepEqual(
    parsePlayerFrameMessage({ type: "frame-ready" }, "nonce-a"),
    { type: "frame-ready" },
  );
  assert.deepEqual(
    parsePlayerFrameMessage(
      { type: "status", status: "ready", nonce: "nonce-a" },
      "nonce-a",
    ),
    {
      type: "status",
      status: "ready",
    },
  );
  assert.equal(
    parsePlayerFrameMessage(
      { type: "status", status: "ready", nonce: "stale" },
      "nonce-a",
    ),
    null,
  );
  assert.equal(
    parsePlayerFrameMessage({ type: "arbitrary", nonce: "nonce-a" }, "nonce-a"),
    null,
  );
});

test("accepts nonce-bound key input from the isolated player frame only", () => {
  assert.deepEqual(
    parsePlayerFrameMessage(
      { type: "key-input", code: "ArrowUp", pressed: true, nonce: "n" },
      "n",
    ),
    { type: "key-input", code: "ArrowUp", pressed: true },
  );
  assert.equal(
    parsePlayerFrameMessage(
      { type: "key-input", code: "ArrowUp", pressed: true, nonce: "old" },
      "n",
    ),
    null,
  );
  assert.equal(
    parsePlayerFrameMessage(
      { type: "key-input", code: "authorization", pressed: true, nonce: "n" },
      "n",
    ),
    null,
  );
});

test("clamps progress and filters unknown error codes", () => {
  assert.deepEqual(
    parsePlayerFrameMessage(
      { type: "status", status: "loading", progress: 4, nonce: "n" },
      "n",
    ),
    {
      type: "status",
      status: "loading",
      progress: 1,
    },
  );
  assert.deepEqual(
    parsePlayerFrameMessage(
      { type: "status", status: "error", errorCode: "secret", nonce: "n" },
      "n",
    ),
    {
      type: "status",
      status: "error",
    },
  );
});

test("accepts only bounded, nonce-bound player diagnostics", () => {
  assert.deepEqual(
    parsePlayerFrameMessage(
      { type: "diagnostic", code: "rom-blob-accepted", bytes: 32768, nonce: "n" },
      "n",
    ),
    { type: "diagnostic", code: "rom-blob-accepted", bytes: 32768 },
  );
  assert.equal(
    parsePlayerFrameMessage(
      { type: "diagnostic", code: "rom-blob-accepted", bytes: 32768, nonce: "stale" },
      "n",
    ),
    null,
  );
  assert.equal(
    parsePlayerFrameMessage(
      { type: "diagnostic", code: "rom-blob-accepted", bytes: 999_999_999, nonce: "n" },
      "n",
    ),
    null,
  );
  assert.equal(
    parsePlayerFrameMessage(
      { type: "diagnostic", code: "private-token", nonce: "n" },
      "n",
    ),
    null,
  );
});

test("accepts only allowlisted SameBoy startup stages and sanitized internal errors", () => {
  assert.deepEqual(
    parsePlayerFrameMessage({
      type: "status",
      status: "error",
      errorCode: "core-load-failed",
      diagnosticStage: "create-audio-and-core",
      internalError: "wasm-runtime-failed",
      nonce: "n",
    }, "n"),
    {
      type: "status",
      status: "error",
      errorCode: "core-load-failed",
      diagnosticStage: "create-audio-and-core",
      internalError: "wasm-runtime-failed",
    },
  );
  assert.deepEqual(
    parsePlayerFrameMessage({
      type: "status",
      status: "error",
      diagnosticStage: "untrusted-detail",
      internalError: "untrusted-detail",
      nonce: "n",
    }, "n"),
    { type: "status", status: "error" },
  );
  assert.deepEqual(
    parsePlayerFrameMessage({
      type: "diagnostic",
      code: "operation",
      operation: "audio-resume",
      operationEvent: "started",
      nonce: "n",
    }, "n"),
    { type: "diagnostic", code: "operation", operation: "audio-resume", operationEvent: "started" },
  );
  assert.deepEqual(parsePlayerFrameMessage({ type: "diagnostic", code: "operation", operation: "audio-resume", operationEvent: "secret", nonce: "n" }, "n"), { type: "diagnostic", code: "operation", operation: "audio-resume" });
});

test("bounds save payloads and rejects malformed message values", () => {
  assert.equal(
    parsePlayerFrameMessage(
      { type: "save-state", payload: new Uint8Array(0), nonce: "n" },
      "n",
    ),
    null,
  );
  assert.equal(
    parsePlayerFrameMessage(
      {
        type: "save-state",
        payload: new Uint8Array(PLAYER_MAX_SAVE_BYTES + 1),
        nonce: "n",
      },
      "n",
    ),
    null,
  );
  const accepted = parsePlayerFrameMessage(
    { type: "save-battery", payload: new Uint8Array([1, 2]), nonce: "n" },
    "n",
  );
  assert.equal(accepted?.type, "save-battery");
  const verifiedN64StateBytes = 16_793_440;
  assert.equal(
    parsePlayerFrameMessage(
      {
        type: "save-state",
        payload: new Uint8Array(verifiedN64StateBytes),
        nonce: "n",
      },
      "n",
    )?.type,
    "save-state",
  );
  assert.equal(parsePlayerFrameMessage(null, "n"), null);
});

test("accepts bounded audio A/B measurements only from the nonce-bound player diagnostic", () => {
  const message = parsePlayerFrameMessage({
    type: "diagnostic",
    code: "audio-test-tone",
    event: "completed",
    contextState: "running",
    contextSampleRate: 48000,
    audioSessionAvailable: false,
    audioSessionType: "unavailable",
    audioSessionState: "unavailable",
    rms: 0.0849,
    peak: 0.12,
    durationMs: 80,
    nonce: "n",
  }, "n");
  assert.deepEqual(message, {
    type: "diagnostic",
    code: "audio-test-tone",
    durationMs: 80,
    audioTestEvent: "completed",
    audioPath: "iframe",
    contextState: "running",
    contextSampleRate: 48000,
    audioSessionAvailable: false,
    audioSessionType: "unavailable",
    audioSessionState: "unavailable",
    rms: 0.0849,
    peak: 0.12,
    signalDetected: true,
  });
  assert.equal(parsePlayerFrameMessage({ type: "diagnostic", code: "audio-test-tone", event: "completed", rms: 0.1, peak: 0.2, nonce: "old" }, "n"), null);
  const bounded = parsePlayerFrameMessage({ type: "diagnostic", code: "audio-test-tone", event: "completed", contextSampleRate: 999999, rms: 4, peak: -1, nonce: "n" }, "n");
  assert.equal(bounded?.type, "diagnostic");
  assert.equal(bounded?.contextSampleRate, undefined);
  assert.equal(bounded?.rms, undefined);
  assert.equal(bounded?.peak, undefined);
});

test("accepts sanitized HTMLAudioElement play results from the player frame", () => {
  assert.deepEqual(parsePlayerFrameMessage({
    type: "diagnostic", code: "html-audio-test", audioPath: "iframe", event: "rejected",
    audioElementErrorName: "NotAllowedError", audioElementReadyState: 0, audioElementNetworkState: 3,
    audioElementCurrentTime: 0, audioElementDuration: null, contextState: "interrupted",
    audioSessionAvailable: false, audioSessionType: "unavailable", audioSessionState: "unavailable", durationMs: 42, nonce: "n",
  }, "n"), {
    type: "diagnostic", code: "html-audio-test", durationMs: 42, audioElementEvent: "rejected", audioPath: "iframe",
    contextState: "interrupted", audioSessionAvailable: false, audioSessionType: "unavailable", audioSessionState: "unavailable",
    audioElementErrorName: "NotAllowedError", audioElementReadyState: 0, audioElementNetworkState: 3,
    audioElementCurrentTime: 0, audioElementDuration: null,
  });
  const invalid = parsePlayerFrameMessage({ type: "diagnostic", code: "html-audio-test", event: "rejected", audioElementErrorName: "private details", audioElementReadyState: 99, nonce: "n" }, "n");
  assert.equal(invalid?.type, "diagnostic");
  assert.equal(invalid?.audioElementErrorName, undefined);
  assert.equal(invalid?.audioElementReadyState, undefined);
});

test("requires a distinct HTTPS player origin outside local development", () => {
  assert.equal(resolvePlayerOrigin("", "https://pixzer.vercel.app"), null);
  assert.equal(
    resolvePlayerOrigin(
      "https://pixzer.vercel.app",
      "https://pixzer.vercel.app",
    ),
    null,
  );
  assert.equal(
    resolvePlayerOrigin("http://emulator.example", "https://pixzer.vercel.app"),
    null,
  );
  assert.equal(
    resolvePlayerOrigin(
      "https://player.example/path",
      "https://pixzer.vercel.app",
    ),
    null,
  );
  assert.equal(
    resolvePlayerOrigin(
      "https://user:secret@player.example",
      "https://pixzer.vercel.app",
    ),
    null,
  );
  assert.equal(
    resolvePlayerOrigin("https://player.example", "https://pixzer.vercel.app"),
    "https://player.example",
  );
  assert.equal(
    resolvePlayerOrigin("http://localhost:3001", "http://localhost:3000"),
    "http://localhost:3001",
  );
});
