import test from "node:test";
import assert from "node:assert/strict";
import { getConsoleActions, getDefaultKeyboardBindings, normalizeKeyboardBindings, rebindKeyboardAction, displayInputValue, controlPreferenceStorageKey, gamepadPreferenceStorageKey, getDefaultGamepadBindings, normalizeGamepadBindings, controllerPlayerStorageKey, playerViewStorageKey, normalizePlayerView, normalizeControllerPlayerIndexes, actionForKeyboardCode, actionInputIndex } from "../../../src/features/emulator/input-controls.mjs";

test("per-console bindings use EmulatorJS 4.2.3 action indexes and requested GB defaults", () => {
  const gb = getConsoleActions("gb");
  assert.equal(gb.find((action) => action.id === "a")?.inputIndex, 8);
  assert.equal(gb.find((action) => action.id === "b")?.inputIndex, 0);
  assert.deepEqual(getDefaultKeyboardBindings("gb"), {
    up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight",
    a: "KeyZ", b: "KeyX", select: "ShiftLeft", start: "Enter",
  });
  assert.equal(getConsoleActions("n64").find((action) => action.id === "cUp")?.inputIndex, 23);
});

test("custom binding rejects conflicts and unsupported keys without changing the current map", () => {
  const current = getDefaultKeyboardBindings("gb");
  const conflict = rebindKeyboardAction("gb", current, "a", "KeyX");
  assert.equal(conflict.ok, false);
  assert.equal(conflict.reason, "conflict");
  assert.equal(rebindKeyboardAction("gb", current, "a", "F12").ok, false);
  const changed = rebindKeyboardAction("gb", current, "a", "KeyC");
  assert.equal(changed.ok, true);
  if (changed.ok) {
    assert.equal(changed.bindings.a, "KeyC");
    assert.equal(actionForKeyboardCode("gb", changed.bindings, "KeyC"), "a");
    assert.equal(actionInputIndex("gb", actionForKeyboardCode("gb", changed.bindings, "KeyC")), 8);
    assert.equal(actionForKeyboardCode("gb", changed.bindings, "KeyZ"), null);
  }
});

test("control preferences are partitioned by authenticated user and console", () => {
  assert.notEqual(controlPreferenceStorageKey("user-a", "gb"), controlPreferenceStorageKey("user-b", "gb"));
  assert.notEqual(controlPreferenceStorageKey("user-a", "gb"), controlPreferenceStorageKey("user-a", "gba"));
  assert.throws(() => controlPreferenceStorageKey("", "gb"), /invalid-control-preference-scope/);
});

test("N64 controller-port preferences are per user and game and default safely to player 1", () => {
  assert.notEqual(controllerPlayerStorageKey("user-a", "pips-pong"), controllerPlayerStorageKey("user-b", "pips-pong"));
  assert.notEqual(controllerPlayerStorageKey("user-a", "pips-pong"), controllerPlayerStorageKey("user-a", "another-n64-game"));
  assert.throws(() => controllerPlayerStorageKey("", "pips-pong"), /invalid-controller-player-scope/);
  assert.deepEqual(normalizeControllerPlayerIndexes(null), [0]);
  assert.deepEqual(normalizeControllerPlayerIndexes([1, 2]), [1, 2]);
  assert.deepEqual(normalizeControllerPlayerIndexes([1, 1, 2, 9, -1, "2"]), [1, 2]);
  assert.deepEqual(normalizeControllerPlayerIndexes([9, -1]), [0]);
});

test("display mode preference is isolated by account and console and defaults safely to full interface", () => {
  assert.notEqual(playerViewStorageKey("user-a", "gb"), playerViewStorageKey("user-b", "gb"));
  assert.notEqual(playerViewStorageKey("user-a", "gb"), playerViewStorageKey("user-a", "gbc"));
  assert.notEqual(playerViewStorageKey("user-a", "gba"), playerViewStorageKey("user-a", "nds"));
  assert.notEqual(playerViewStorageKey("user-a", "nds"), playerViewStorageKey("user-a", "n64"));
  assert.throws(() => playerViewStorageKey("", "gb"), /invalid-player-view-scope/);
  assert.throws(() => playerViewStorageKey("user-a", "unknown"), /invalid-player-view-scope/);
  assert.equal(normalizePlayerView(null), "full");
  assert.equal(normalizePlayerView("unexpected"), "full");
  assert.equal(normalizePlayerView("solo"), "solo");
});

test("stored bindings are constrained to known unique actions and values", () => {
  const result = normalizeKeyboardBindings("gb", { a: "KeyX", b: "KeyX", unknown: "KeyD", up: "F12" });
  assert.notEqual(result.a, result.b);
  assert.equal("unknown" in result, false);
  assert.equal(result.up, "ArrowUp");
});

test("Game Boy gamepad profile maps standard controls and is scoped to account and console", () => {
  assert.deepEqual(getDefaultGamepadBindings("gb"), { a: 0, b: 1, select: 8, start: 9, up: 12, down: 13, left: 14, right: 15 });
  assert.equal(gamepadPreferenceStorageKey("user-1", "gb"), "pixzer:player-gamepad:user-1:gb");
  assert.deepEqual(normalizeGamepadBindings("gb", { a: 7, b: 7 }), { a: 7, b: 1, select: 8, start: 9, up: 12, down: 13, left: 14, right: 15 });
});

test("digital and analog button values use EmulatorJS's documented input API convention", () => {
  assert.equal(displayInputValue(8, true), 1);
  assert.equal(displayInputValue(8, false), 0);
  assert.equal(displayInputValue(16, true), 0x7fff);
  assert.equal(displayInputValue(23, false), 0);
});
