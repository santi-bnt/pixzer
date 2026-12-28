import { expect, test } from "@playwright/test";

test("direct SameBoy WASM boots legal Game Boy 2048 and changes the framebuffer on input", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Load legal 2048 fixture" }).click();
  await expect(page.locator("#status")).toContainText('"state":"ready"', { timeout: 20_000 });

  const before = await page.locator("#screen").evaluate((canvas) => {
    const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
    let hash = 2166136261;
    for (let index = 0; index < data.length; index += 1) hash = Math.imul(hash ^ data[index], 16777619);
    return { width: canvas.width, height: canvas.height, hash: hash >>> 0 };
  });
  expect(before.width).toBeGreaterThanOrEqual(160);
  expect(before.height).toBeGreaterThanOrEqual(144);

  const game = await page.evaluate(() => {
    const runtime = window.runtime;
    // Let SameBoy's legal embedded boot ROM finish its Nintendo startup sequence
    // before comparing gameplay frames. The framebuffer intentionally changes
    // during that boot animation even while no buttons are pressed.
    for (let frame = 0; frame < 400; frame += 1) runtime.runFrame();
    const hash = () => {
      const pixels = document.querySelector("#screen").getContext("2d").getImageData(0, 0, 160, 144).data;
      let value = 2166136261;
      for (let index = 0; index < pixels.length; index += 1) value = Math.imul(value ^ pixels[index], 16777619);
      return value >>> 0;
    };
    const baselineHash = hash();
    const bootPixels = document.querySelector("#screen").getContext("2d").getImageData(0, 0, 160, 144).data;
    const bootColors = new Set();
    for (let index = 0; index < bootPixels.length; index += 4) bootColors.add(`${bootPixels[index]},${bootPixels[index + 1]},${bootPixels[index + 2]}`);
    for (let frame = 0; frame < 60; frame += 1) runtime.runFrame();
    const stableHash = hash();
    runtime.setButtons(1 << 3);
    for (let frame = 0; frame < 12; frame += 1) runtime.runFrame();
    const polledDuringStart = runtime.getPolledButtons();
    runtime.setButtons(0);
    for (let frame = 0; frame < 120; frame += 1) runtime.runFrame();
    const startedHash = hash();
    const initialState = runtime.saveState();
    runtime.setButtons(1 << 4);
    for (let frame = 0; frame < 12; frame += 1) runtime.runFrame();
    runtime.setButtons(0);
    for (let frame = 0; frame < 120; frame += 1) runtime.runFrame();
    const movedHash = hash();
    const stats = runtime.getAudioStats();
    const battery = runtime.saveBattery();
    const batteryRestored = runtime.restoreBattery(battery);
    const restored = runtime.restoreState(initialState);
    const restoredHash = hash();
    return { saveBytes: initialState.byteLength, batteryBytes: battery.byteLength, batteryRestored, baselineHash, bootColors: [...bootColors], stableHash, polledDuringStart, startedHash, movedHash, restoredHash, restored, stats };
  });
  expect(game.saveBytes).toBeGreaterThan(0);
  expect(game.polledDuringStart).toBe(1 << 3);
  expect(game.stableHash).toBe(game.baselineHash);
  expect(game.startedHash).not.toBe(game.baselineHash);
  expect(game.movedHash).not.toBe(game.startedHash);
  expect(game.restored).toBe(true);
  expect(game.stats.sampleRate).toBeGreaterThan(8000);
  expect(game.stats.frames).toBeGreaterThan(0);
  expect(game.batteryBytes).toBeGreaterThan(0);
  expect(game.batteryRestored).toBe(true);
  expect(game.restoredHash).toBe(game.startedHash);
  expect(errors).toEqual([]);
});
