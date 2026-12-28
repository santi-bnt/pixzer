import test from "node:test";
import assert from "node:assert/strict";
import { createSaveSlotId } from "../../../src/features/emulator/save-identity.mjs";

const hash = "a".repeat(64);

test("save slot identity isolates console, core, version and exact game bytes", () => {
  const base = createSaveSlotId("gb", "gambatte", "4.2.3", hash);
  assert.equal(base, `v1:gb:gambatte:4.2.3:${hash}`);
  assert.notEqual(base, createSaveSlotId("gbc", "gambatte", "4.2.3", hash));
  assert.notEqual(base, createSaveSlotId("gb", "othercore", "4.2.3", hash));
  assert.notEqual(base, createSaveSlotId("gb", "gambatte", "4.2.4", hash));
  assert.notEqual(
    base,
    createSaveSlotId("gb", "gambatte", "4.2.3", "b".repeat(64)),
  );
});

test("save slot identity rejects untrusted fields", () => {
  assert.throws(
    () => createSaveSlotId("psx", "core", "1.0", hash),
    /save-identity-invalid/,
  );
  assert.throws(
    () => createSaveSlotId("gb", "../../core", "1.0", hash),
    /save-identity-invalid/,
  );
  assert.throws(
    () => createSaveSlotId("gb", "core", "1.0", "bad"),
    /save-identity-invalid/,
  );
});
