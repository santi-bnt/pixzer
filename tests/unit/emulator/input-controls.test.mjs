import test from "node:test";
import assert from "node:assert/strict";
import { getConsoleActions, getDefaultKeyboardBindings, normalizeKeyboardBindings, rebindKeyboardAction, displayInputValue, controlPreferenceStorageKey, actionForKeyboardCode, actionInputIndex } from "../../../src/features/emulator/input-controls.mjs";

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

test("stored bindings are constrained to known unique actions and values", () => {
  const result = normalizeKeyboardBindings("gb", { a: "KeyX", b: "KeyX", unknown: "KeyD", up: "F12" });
  assert.notEqual(result.a, result.b);
  assert.equal("unknown" in result, false);
  assert.equal(result.up, "ArrowUp");
});

test("digital and analog button values use EmulatorJS's documented input API convention", () => {
  assert.equal(displayInputValue(8, true), 1);
  assert.equal(displayInputValue(8, false), 0);
  assert.equal(displayInputValue(16, true), 0x7fff);
  assert.equal(displayInputValue(23, false), 0);
});
