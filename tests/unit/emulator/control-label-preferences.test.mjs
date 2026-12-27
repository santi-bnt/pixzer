import test from "node:test";
import assert from "node:assert/strict";
import {
  controlLabelPreferenceStorageKey,
  defaultControlLabelMode,
  normalizeControlLabelMode,
} from "../../../src/features/emulator/control-label-preferences.mjs";

test("control label preferences are account and console scoped", () => {
  assert.equal(controlLabelPreferenceStorageKey("user-1", "gb"), "pixzer:control-labels:user-1:gb");
  assert.notEqual(controlLabelPreferenceStorageKey("user-1", "gb"), controlLabelPreferenceStorageKey("user-1", "gba"));
  assert.throws(() => controlLabelPreferenceStorageKey("", "gb"), /invalid-control-label-scope/);
});

test("control label modes normalize explicitly and choose capability defaults", () => {
  for (const mode of ["console", "keys", "both", "none"]) assert.equal(normalizeControlLabelMode(mode), mode);
  assert.equal(normalizeControlLabelMode("unexpected"), null);
  assert.equal(defaultControlLabelMode(false), "both");
  assert.equal(defaultControlLabelMode(true), "console");
});
