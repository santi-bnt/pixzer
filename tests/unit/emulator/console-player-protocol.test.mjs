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
