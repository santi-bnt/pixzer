import test from "node:test";
import assert from "node:assert/strict";
import {
  formatPlayerFileSize,
  getPlayerLaunchCopy,
} from "../../../src/features/emulator/player-launch-presentation.mjs";

test("player sizes keep small game files readable", () => {
  assert.equal(formatPlayerFileSize(32_768), "32 KB");
  assert.equal(formatPlayerFileSize(1024), "1 KB");
  assert.equal(formatPlayerFileSize(999), "999 B");
  assert.equal(formatPlayerFileSize(0), "0 B");
});

test("player sizes reject malformed values and format larger files", () => {
  assert.equal(formatPlayerFileSize(-1), "Size unavailable");
  assert.equal(formatPlayerFileSize(Number.NaN), "Size unavailable");
  assert.equal(formatPlayerFileSize(1_572_864), "1.5 MB");
  assert.equal(formatPlayerFileSize(1_610_612_736), "1.5 GB");
});

test("launch copy distinguishes pending phases and never reports success before ready", () => {
  assert.equal(getPlayerLaunchCopy("idle").title, "Ready to play");
  assert.equal(getPlayerLaunchCopy("downloading").title, "Downloading your game");
  assert.equal(getPlayerLaunchCopy("verifying").title, "Verifying the game file");
  assert.equal(getPlayerLaunchCopy("launching").title, "Preparing the player");
  assert.equal(getPlayerLaunchCopy("loading").title, "Starting the emulator");
  assert.equal(getPlayerLaunchCopy("error").title, "The player could not start");
  assert.equal(getPlayerLaunchCopy("unknown").title, "The player could not start");
});
