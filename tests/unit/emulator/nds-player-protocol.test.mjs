import test from "node:test";
import assert from "node:assert/strict";
import {
  NDS_PLAYER_MAX_SAVE_BYTES,
  parseNdsFrameMessage,
  resolveNdsPlayerOrigin,
} from "../../../src/features/emulator/nds-player-protocol.mjs";

test("accepts only known player messages with the active nonce", () => {
  assert.deepEqual(parseNdsFrameMessage({ type: "frame-ready" }, "nonce-a"), { type: "frame-ready" });
  assert.deepEqual(parseNdsFrameMessage({ type: "status", status: "ready", nonce: "nonce-a" }, "nonce-a"), {
    type: "status", status: "ready",
  });
  assert.equal(parseNdsFrameMessage({ type: "status", status: "ready", nonce: "stale" }, "nonce-a"), null);
  assert.equal(parseNdsFrameMessage({ type: "arbitrary", nonce: "nonce-a" }, "nonce-a"), null);
});

test("clamps progress and filters unknown error codes", () => {
  assert.deepEqual(parseNdsFrameMessage({ type: "status", status: "loading", progress: 4, nonce: "n" }, "n"), {
    type: "status", status: "loading", progress: 1,
  });
  assert.deepEqual(parseNdsFrameMessage({ type: "status", status: "error", errorCode: "secret", nonce: "n" }, "n"), {
    type: "status", status: "error",
  });
});

test("bounds save payloads and rejects malformed message values", () => {
  assert.equal(parseNdsFrameMessage({ type: "save-state", payload: new Uint8Array(0), nonce: "n" }, "n"), null);
  assert.equal(parseNdsFrameMessage({ type: "save-state", payload: new Uint8Array(NDS_PLAYER_MAX_SAVE_BYTES + 1), nonce: "n" }, "n"), null);
  const accepted = parseNdsFrameMessage({ type: "save-battery", payload: new Uint8Array([1, 2]), nonce: "n" }, "n");
  assert.equal(accepted?.type, "save-battery");
  assert.equal(parseNdsFrameMessage(null, "n"), null);
});

test("requires a distinct HTTPS player origin outside local development", () => {
  assert.equal(resolveNdsPlayerOrigin("", "https://pixzer.vercel.app"), null);
  assert.equal(resolveNdsPlayerOrigin("https://pixzer.vercel.app", "https://pixzer.vercel.app"), null);
  assert.equal(resolveNdsPlayerOrigin("http://emulator.example", "https://pixzer.vercel.app"), null);
  assert.equal(resolveNdsPlayerOrigin("https://player.example/path", "https://pixzer.vercel.app"), null);
  assert.equal(resolveNdsPlayerOrigin("https://user:secret@player.example", "https://pixzer.vercel.app"), null);
  assert.equal(resolveNdsPlayerOrigin("https://player.example", "https://pixzer.vercel.app"), "https://player.example");
  assert.equal(resolveNdsPlayerOrigin("http://localhost:3001", "http://localhost:3000"), "http://localhost:3001");
});
