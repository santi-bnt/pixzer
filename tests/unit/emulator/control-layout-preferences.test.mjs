import test from "node:test";
import assert from "node:assert/strict";
import {
  adjustGameBoyControlRects,
  defaultGameBoyControlLayout,
  isValidGameBoyControlRects,
  parseGameBoyControlLayout,
} from "../../../src/features/emulator/control-layout-preferences.mjs";

const base = {
  dpad: { left: 0.04, top: 0.58, width: 0.18, height: 0.31 },
  a: { left: 0.8, top: 0.58, width: 0.14, height: 0.07 },
  b: { left: 0.62, top: 0.68, width: 0.14, height: 0.07 },
  start: { left: 0.54, top: 0.84, width: 0.13, height: 0.05 },
  select: { left: 0.31, top: 0.84, width: 0.13, height: 0.05 },
};

test("control layout defaults are valid and shared across orientations", () => {
  const layout = defaultGameBoyControlLayout();
  assert.deepEqual(layout.portrait, layout.landscape);
  assert.equal(layout.version, 1);
  assert.equal(isValidGameBoyControlRects(adjustGameBoyControlRects(base, layout.portrait), { left: 0.04, top: 0.05, width: 0.92, height: 0.38 }), true);
});

test("saved control layout is validated and invalid or overlapping geometry is rejected", () => {
  const defaults = defaultGameBoyControlLayout();
  const saved = structuredClone(defaults);
  saved.portrait.dpad.dx = 0.04;
  assert.deepEqual(parseGameBoyControlLayout(JSON.stringify(saved)), saved);
  assert.equal(parseGameBoyControlLayout('{invalid'), null);
  assert.equal(parseGameBoyControlLayout({ ...saved, landscape: { ...saved.landscape, a: { dx: 0, dy: 0, scale: 9 } } }), null);

  const overlap = structuredClone(defaults.portrait);
  overlap.a.dx = -0.2;
  overlap.a.dy = 0.1;
  assert.equal(isValidGameBoyControlRects(adjustGameBoyControlRects(base, overlap), null), false);
});
