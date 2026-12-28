import test from "node:test";
import assert from "node:assert/strict";
import {
  consoleShellColorStorageKey,
  getConsoleShellColors,
  normalizeConsoleShellColor,
} from "../../../src/features/emulator/console-shell-colors.mjs";

test("each console has an independent classic default and user-scoped preference", () => {
  const expected = { gb: "classic", gbc: "teal", gba: "indigo", nds: "silver", n64: "gray" };
  for (const [consoleId, color] of Object.entries(expected)) {
    assert.equal(normalizeConsoleShellColor(consoleId, "invalid"), color);
    assert.equal(normalizeConsoleShellColor(consoleId, color), color);
    assert.equal(consoleShellColorStorageKey("user-1", consoleId), `pixzer:console-shell-color:user-1:${consoleId}`);
    assert.notEqual(consoleShellColorStorageKey("user-1", consoleId), consoleShellColorStorageKey("user-2", consoleId));
  }
});

test("shell palette options are known and return detached values", () => {
  for (const consoleId of ["gb", "gbc", "gba", "nds", "n64"]) {
    const colors = getConsoleShellColors(consoleId);
    assert.ok(colors.length >= 3);
    const first = colors[0];
    first.label = "changed";
    assert.notEqual(getConsoleShellColors(consoleId)[0].label, "changed");
  }
});

test("invalid shell color scopes are rejected", () => {
  assert.throws(() => consoleShellColorStorageKey("", "gb"), /invalid-console-shell-color-scope/);
  assert.throws(() => consoleShellColorStorageKey("user", "unknown"), /invalid-console-shell-color-scope/);
  assert.throws(() => normalizeConsoleShellColor("unknown", "classic"), /unsupported-console-shell-color/);
});
