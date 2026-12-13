import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";

const fixturePath = path.join(
  process.env.PIXZER_TEST_ROM_DIR ?? path.join(process.env.TEMP ?? "/tmp", "pixzer-emulator-test-fixtures"),
  "n64-pips-pong.z64",
);

async function n64GameplayRegions(frame, canvas) {
  const screenshot = await canvas.screenshot({ type: "png" });
  return frame.evaluate(async (encodedScreenshot) => {
    const bytes = Uint8Array.from(atob(encodedScreenshot), (value) => value.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const context = new OffscreenCanvas(bitmap.width, bitmap.height)
      .getContext("2d", { willReadFrequently: true });
    if (!context) return null;
    context.drawImage(bitmap, 0, 0);
    const regions = {
      leftScore: { x: 0.12, y: 0.07, width: 0.2, height: 0.08 },
      rightScore: { x: 0.66, y: 0.07, width: 0.2, height: 0.08 },
      leftPaddle: { x: 0.14, y: 0.39, width: 0.055, height: 0.2 },
      rightPaddle: { x: 0.8, y: 0.39, width: 0.055, height: 0.2 },
    };
    const result = {};
    for (const [name, region] of Object.entries(regions)) {
      const x = Math.round(region.x * bitmap.width);
      const y = Math.round(region.y * bitmap.height);
      const width = Math.round(region.width * bitmap.width);
      const height = Math.round(region.height * bitmap.height);
      const pixels = context.getImageData(x, y, width, height).data;
      let brightPixels = 0;
      let weightedY = 0;
      for (let py = 0; py < height; py += 1) {
        for (let px = 0; px < width; px += 1) {
          const offset = (py * width + px) * 4;
          if (pixels[offset] + pixels[offset + 1] + pixels[offset + 2] > 45) {
            brightPixels += 1;
            weightedY += y + py;
          }
        }
      }
      result[name] = {
        brightPixels,
        centroidY: brightPixels ? weightedY / brightPixels : null,
      };
    }
    bitmap.close();
    return result;
  }, screenshot.toString("base64"));
}

async function pressKey(page, key, holdMs = 180) {
  await page.keyboard.down(key);
  await page.waitForTimeout(holdMs);
  await page.keyboard.up(key);
  await page.waitForTimeout(120);
}

test("N64 game-local controller routing sends ports 2/3 to EmulatorJS player indexes 1/2", async ({ page }, testInfo) => {
  const fixture = await readFile(fixturePath);
  expect(fixture.byteLength).toBe(1_310_720);
  await page.addInitScript(() => {
    if (sessionStorage.getItem("pixzer-n64-routing-test-initialized") === "1") return;
    localStorage.clear();
    sessionStorage.setItem("pixzer-n64-routing-test-initialized", "1");
  });
  await page.route("**/api/games/local-controls-fixture-n64/download", async (route) => {
    await route.fulfill({
      status: 200,
      headers: {
        "content-type": "application/octet-stream",
        "content-length": String(fixture.byteLength),
        "cache-control": "no-store",
      },
      body: fixture,
    });
  });

  await page.goto("/dev-test/emulator-controls?console=n64");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByText("Game running.", { exact: false })).toBeVisible({ timeout: 90_000 });
  let frame = page.frame({ url: /player-frame\.html/ });
  expect(frame).toBeTruthy();
  let canvas = frame.locator("#game canvas");
  await expect(canvas).toBeVisible();

  const instrument = async () => frame.evaluate(() => {
    const manager = window.EJS_emulator?.gameManager;
    if (!manager) throw new Error("emulator-game-manager-unavailable");
    window.__observedN64Inputs = [];
    const original = manager.simulateInput.bind(manager);
    manager.simulateInput = (...args) => {
      window.__observedN64Inputs.push(args);
      return original(...args);
    };
  });
  await instrument();
  const calls = () => frame.evaluate(() => window.__observedN64Inputs ?? []);

  await page.getByRole("button", { name: "Configure controls" }).click();
  const panel = page.getByRole("region", { name: "Configure controls" });
  const player1 = panel.getByLabel("Player 1 (port 1)");
  const player2 = panel.getByLabel("Player 2 (port 2)");
  const player3 = panel.getByLabel("Player 3 (port 3)");
  await expect(player1).toBeChecked();
  await expect(player2).not.toBeChecked();
  await expect(player3).not.toBeChecked();
  const preferenceKey = "pixzer:controller-players:local-controls-test-user:local-controls-fixture-n64";

  // Normal N64 games keep the default player index 0 (documented Player 1).
  const beforePlayer1 = (await calls()).length;
  await canvas.click();
  await page.keyboard.down("w");
  await page.waitForTimeout(120);
  await page.keyboard.up("w");
  await expect.poll(async () => (await calls()).slice(beforePlayer1)
    .some(([player, index, value]) => player === 0 && index === 19 && value === 32767)).toBe(true);
  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), preferenceKey)).toBeNull();

  await player2.check();
  await player3.check();
  await player1.uncheck();
  await expect.poll(() => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "[]"), preferenceKey)).toEqual([1, 2]);
  await canvas.click();
  const beforePorts23 = (await calls()).length;
  await page.keyboard.down("w");
  await page.waitForTimeout(120);
  await page.keyboard.up("w");
  await expect.poll(async () => (await calls()).slice(beforePorts23)
    .some(([player, index, value]) => player === 1 && index === 19 && value === 32767)).toBe(true);
  await expect.poll(async () => (await calls()).slice(beforePorts23)
    .some(([player, index, value]) => player === 2 && index === 19 && value === 32767)).toBe(true);
  await expect.poll(async () => (await calls()).slice(beforePorts23)
    .some(([player, index, value]) => player === 1 && index === 19 && value === 0)).toBe(true);
  await expect.poll(async () => (await calls()).slice(beforePorts23)
    .some(([player, index, value]) => player === 2 && index === 19 && value === 0)).toBe(true);
  const beforeAnalogDownPorts23 = (await calls()).length;
  await page.keyboard.down("s");
  await page.waitForTimeout(120);
  await page.keyboard.up("s");
  await expect.poll(async () => (await calls()).slice(beforeAnalogDownPorts23)
    .some(([player, index, value]) => player === 1 && index === 18 && value === 32767)).toBe(true);
  await expect.poll(async () => (await calls()).slice(beforeAnalogDownPorts23)
    .some(([player, index, value]) => player === 2 && index === 18 && value === 32767)).toBe(true);

  const beforeB = (await calls()).length;
  await canvas.click();
  await page.keyboard.down("x");
  await page.waitForTimeout(100);
  await page.keyboard.up("x");
  await expect.poll(async () => (await calls()).slice(beforeB)
    .some(([player, index, value]) => player === 1 && index === 1 && value === 1)).toBe(true);
  await expect.poll(async () => (await calls()).slice(beforeB)
    .some(([player, index, value]) => player === 2 && index === 1 && value === 1)).toBe(true);

  // Reboot to a clean title menu after the routing probes above, which have
  // intentionally moved the menu controls. Keep the saved game-local ports.
  await page.reload();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByText("Game running.", { exact: false })).toBeVisible({ timeout: 90_000 });
  frame = page.frame({ url: /player-frame\.html/ });
  expect(frame).toBeTruthy();
  canvas = frame.locator("#game canvas");
  await expect(canvas).toBeVisible();
  await page.getByRole("button", { name: "Configure controls" }).click();
  const restoredPorts = page.getByRole("region", { name: "Configure controls" });
  await expect(restoredPorts.getByLabel("Player 1 (port 1)")).not.toBeChecked();
  await expect(restoredPorts.getByLabel("Player 2 (port 2)")).toBeChecked();
  await expect(restoredPorts.getByLabel("Player 3 (port 3)")).toBeChecked();
  await instrument();

  // The clean Pip's Pong title menu already highlights Start. Select it with
  // the mapped Enter/Start action; avoid moving the cursor into Options first.
  await canvas.click();
  await pressKey(page, "Enter", 700);
  const menuInputs = await calls();
  expect(menuInputs.some(([player, index, value]) => player === 1 && index === 3 && value === 1)).toBe(true);
  expect(menuInputs.some(([player, index, value]) => player === 2 && index === 3 && value === 1)).toBe(true);
  const menuProbe = await n64GameplayRegions(frame, canvas);
  await testInfo.attach("n64-react-player-menu-inputs.json", {
    body: JSON.stringify({ inputSequence: ["Enter"], observedInputs: menuInputs, scene: menuProbe }, null, 2),
    contentType: "application/json",
  });
  await expect.poll(async () => {
    const scene = await n64GameplayRegions(frame, canvas);
    return Boolean(scene?.leftScore.brightPixels > 10 && scene?.rightScore.brightPixels > 10 &&
      scene?.leftPaddle.brightPixels > 10 && scene?.rightPaddle.brightPixels > 10);
  }, { timeout: 20_000 }).toBe(true);
  const gameplayBeforeAnalog = await n64GameplayRegions(frame, canvas);
  expect(gameplayBeforeAnalog?.leftScore.brightPixels).toBeGreaterThan(10);
  expect(gameplayBeforeAnalog?.rightScore.brightPixels).toBeGreaterThan(10);
  expect(gameplayBeforeAnalog?.leftPaddle.brightPixels).toBeGreaterThan(10);
  expect(gameplayBeforeAnalog?.rightPaddle.brightPixels).toBeGreaterThan(10);
  const beforeAnalogUp = (await calls()).length;
  await page.keyboard.down("w");
  await page.waitForTimeout(700);
  await page.keyboard.up("w");
  await expect.poll(async () => (await calls()).slice(beforeAnalogUp)
    .some(([player, index, value]) => player === 1 && index === 19 && value === 32767)).toBe(true);
  await expect.poll(async () => (await calls()).slice(beforeAnalogUp)
    .some(([player, index, value]) => player === 2 && index === 19 && value === 32767)).toBe(true);
  const paddleAfterUp = await n64GameplayRegions(frame, canvas);
  const beforeAnalogDown = (await calls()).length;
  await page.keyboard.down("s");
  await page.waitForTimeout(700);
  await page.keyboard.up("s");
  await expect.poll(async () => (await calls()).slice(beforeAnalogDown)
    .some(([player, index, value]) => player === 1 && index === 18 && value === 32767)).toBe(true);
  await expect.poll(async () => (await calls()).slice(beforeAnalogDown)
    .some(([player, index, value]) => player === 2 && index === 18 && value === 32767)).toBe(true);
  const paddleAfterDown = await n64GameplayRegions(frame, canvas);
  expect(paddleAfterUp?.leftPaddle.centroidY).not.toBe(gameplayBeforeAnalog?.leftPaddle.centroidY);
  expect(paddleAfterDown?.leftPaddle.centroidY).not.toBe(paddleAfterUp?.leftPaddle.centroidY);
  await page.screenshot({ path: testInfo.outputPath("n64-pips-pong-gameplay.png"), fullPage: true });

  await page.reload();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByText("Game running.", { exact: false })).toBeVisible({ timeout: 90_000 });
  await page.getByRole("button", { name: "Configure controls" }).click();
  const restoredPanel = page.getByRole("region", { name: "Configure controls" });
  await expect(restoredPanel.getByLabel("Player 1 (port 1)")).not.toBeChecked();
  await expect(restoredPanel.getByLabel("Player 2 (port 2)")).toBeChecked();
  await expect(restoredPanel.getByLabel("Player 3 (port 3)")).toBeChecked();
});
