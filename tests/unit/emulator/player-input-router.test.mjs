import test from "node:test";
import assert from "node:assert/strict";
import { PlayerInputRouter, dpadActionsAt } from "../../../src/features/emulator/player-input-router.mjs";

test("router merges simultaneous sources and emits only real logical transitions", () => {
  const router = new PlayerInputRouter();
  assert.deepEqual(router.setSourceActions("key:KeyZ", ["a"]), [{ action: "a", pressed: true }]);
  assert.deepEqual(router.setSourceActions("pointer:4", ["a"]), []);
  assert.deepEqual(router.releaseSource("key:KeyZ"), []);
  assert.deepEqual(router.pressedActions(), new Set(["a"]));
  assert.deepEqual(router.releaseSource("pointer:4"), [{ action: "a", pressed: false }]);
});

test("source replacement releases and presses directions during a d-pad slide", () => {
  const router = new PlayerInputRouter();
  assert.deepEqual(router.setSourceActions("pointer:1", ["up"]), [{ action: "up", pressed: true }]);
  assert.deepEqual(router.setSourceActions("pointer:1", ["right"]), [
    { action: "up", pressed: false }, { action: "right", pressed: true },
  ]);
  assert.deepEqual(router.setSourceActions("pointer:1", []), [{ action: "right", pressed: false }]);
});

test("repeated source state is semantically unchanged even though pressedActions returns a fresh Set", () => {
  const router = new PlayerInputRouter();
  router.setSourceActions("gamepad:0:button:0", ["a"]);
  const first = router.pressedActions();
  const second = router.pressedActions();
  assert.notEqual(first, second);
  assert.deepEqual(first, second);
  assert.deepEqual(router.setSourceActions("gamepad:0:button:0", ["a"]), []);
  assert.deepEqual(router.releaseSource("gamepad:0:button:0"), [{ action: "a", pressed: false }]);
});

test("clear releases each logical action once and is safe to repeat", () => {
  const router = new PlayerInputRouter();
  router.setSourceActions("pad", ["up", "right"]);
  router.setSourceActions("another-pad", ["right", "a"]);
  assert.deepEqual(router.clear(), [
    { action: "up", pressed: false }, { action: "right", pressed: false }, { action: "a", pressed: false },
  ]);
  assert.deepEqual(router.clear(), []);
});

test("d-pad reports all eight directions and a center neutral zone", () => {
  const point = (angle) => ({ x: 50 + Math.cos(angle) * 38, y: 50 + Math.sin(angle) * 38 });
  const expected = [["right"], ["right", "down"], ["down"], ["down", "left"], ["left"], ["left", "up"], ["up"], ["up", "right"]];
  for (let index = 0; index < 8; index += 1) {
    const position = point(index * Math.PI / 4);
    assert.deepEqual(dpadActionsAt(position.x, position.y, 100, 100), expected[index]);
  }
  assert.deepEqual(dpadActionsAt(50, 50, 100, 100), []);
});

test("d-pad coordinates on all edges remain interactive and centered square stays neutral", () => {
  assert.deepEqual(dpadActionsAt(0, 50, 100, 100), ["left"]);
  assert.deepEqual(dpadActionsAt(100, 50, 100, 100), ["right"]);
  assert.deepEqual(dpadActionsAt(50, 0, 100, 100), ["up"]);
  assert.deepEqual(dpadActionsAt(50, 100, 100, 100), ["down"]);
  assert.deepEqual(dpadActionsAt(50, 50, 0, 100), []);
});
