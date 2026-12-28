import { readFile } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";

test("ConsolePlayer input cleanup and control settings do not render-loop under Strict Mode", async ({ page }) => {
  test.setTimeout(150_000);
  const fixturePath = path.resolve(process.env.PIXZER_TEST_ROM_DIR ?? path.join(process.env.TEMP ?? "/tmp", "pixzer-emulator-test-fixtures"), "gb-2048.gb");
  const fixture = await readFile(fixturePath);
  const pageErrors = [];
  const depthErrors = [];
  const consoleErrors = [];
  let downloadCount = 0;
  page.on("pageerror", (error) => {
    pageErrors.push(error.message);
    if (/maximum update depth/i.test(error.message)) depthErrors.push(error.message);
  });
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    consoleErrors.push(message.text());
    if (/maximum update depth/i.test(message.text())) depthErrors.push(message.text());
  });
  await page.route("**/api/games/local-controls-fixture/download", async (route) => {
    downloadCount += 1;
    await route.fulfill({ status: 200, headers: { "content-type": "application/octet-stream", "content-length": String(fixture.byteLength), "cache-control": "no-store" }, body: fixture });
  });

  await page.goto("/dev-test/emulator-controls?console=gb");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  const iframe = page.locator("iframe[title]");
  await expect(iframe).toBeVisible({ timeout: 90_000 });
  await expect.poll(() => page.frames().some((candidate) => /player-frame\.html/.test(candidate.url())), { timeout: 30_000 }).toBe(true);
  const frame = page.frame({ url: /player-frame\.html/ });
  expect(frame).toBeTruthy();
  await frame.waitForFunction(() => Boolean(window.EJS_emulator?.gameManager), null, { timeout: 90_000 });
  await frame.evaluate(() => {
    window.__inputRegressionCalls = [];
    window.__inputRegressionInstance = window.EJS_emulator;
    const manager = window.EJS_emulator.gameManager;
    const original = manager.simulateInput.bind(manager);
    manager.simulateInput = (...args) => { window.__inputRegressionCalls.push(args); return original(...args); };
  });
  const framebuffer = page.frameLocator('iframe[title]').locator("#game canvas");
  await expect(framebuffer).toBeVisible();
  const framebufferHash = async () => createHash("sha256").update(await framebuffer.screenshot()).digest("hex");
  const framebufferColorCount = async () => {
    const screenshot = await framebuffer.screenshot({ type: "png" });
    return frame.evaluate(async (encodedScreenshot) => {
      const binary = atob(encodedScreenshot);
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index += 1)
        bytes[index] = binary.charCodeAt(index);
      const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const sample = new OffscreenCanvas(24, 24);
      const context = sample.getContext("2d", { willReadFrequently: true });
      if (!context) return 0;
      context.drawImage(bitmap, 0, 0, sample.width, sample.height);
      bitmap.close();
      const pixels = context.getImageData(0, 0, sample.width, sample.height).data;
      const colors = new Set();
      for (let index = 0; index < pixels.length; index += 4)
        colors.add(`${pixels[index]},${pixels[index + 1]},${pixels[index + 2]},${pixels[index + 3]}`);
      return colors.size;
    }, screenshot.toString("base64"));
  };
  await expect.poll(framebufferColorCount, { timeout: 30_000 }).toBeGreaterThan(1);
  const titleScreen = await framebufferHash();
  await page.keyboard.down("Enter");
  await page.waitForTimeout(400);
  expect(await frame.evaluate(() => window.__inputRegressionCalls.filter(([, index]) => index === 3))).toEqual([[0, 3, 1]]);
  const startedScreen = await framebufferHash();
  expect(startedScreen).not.toBe(titleScreen);
  await page.keyboard.up("Enter");
  await expect.poll(() => frame.evaluate(() => window.__inputRegressionCalls.filter(([, index, value]) => index === 3 && value === 0).length)).toBe(1);

  const dpad = page.locator('[data-directional-pad="modern"]');
  const dpadBox = await dpad.boundingBox();
  expect(dpadBox).toBeTruthy();
  if (!dpadBox) throw new Error("modern-dpad-not-visible");
  await page.mouse.move(dpadBox.x + dpadBox.width * 0.8, dpadBox.y + dpadBox.height * 0.5);
  await page.mouse.down();
  await page.waitForTimeout(400);
  expect((await frame.evaluate(() => window.__inputRegressionCalls.filter(([, index]) => index === 7))).at(-1)).toEqual([0, 7, 1]);
  const movedScreen = await framebufferHash();
  expect(movedScreen).not.toBe(startedScreen);
  await page.mouse.up();
  await expect.poll(() => frame.evaluate(() => window.__inputRegressionCalls.filter(([, index, value]) => index === 7 && value === 0).length)).toBe(1);

  const aButton = page.locator('button[data-control-action="a"]');
  const aBox = await aButton.boundingBox();
  expect(aBox).toBeTruthy();
  if (!aBox) throw new Error("game-boy-a-button-not-visible");
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, configuration: "mobile" });
  const touchDpadPoint = { x: dpadBox.x + dpadBox.width * 0.8, y: dpadBox.y + dpadBox.height * 0.5, id: 1, radiusX: 3, radiusY: 3, force: 1 };
  const touchAButton = { x: aBox.x + aBox.width * 0.5, y: aBox.y + aBox.height * 0.5, id: 2, radiusX: 3, radiusY: 3, force: 1 };
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [touchDpadPoint, touchAButton] });
  await page.waitForTimeout(120);
  const simultaneous = await frame.evaluate(() => window.__inputRegressionCalls.slice(-2));
  expect(simultaneous).toContainEqual([0, 7, 1]);
  expect(simultaneous).toContainEqual([0, 8, 1]);
  const upDpadPoint = { ...touchDpadPoint, x: dpadBox.x + dpadBox.width * 0.5, y: dpadBox.y + dpadBox.height * 0.1 };
  await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [upDpadPoint, touchAButton] });
  await page.waitForTimeout(120);
  const glided = await frame.evaluate(() => window.__inputRegressionCalls.slice(-3));
  expect(glided).toContainEqual([0, 7, 0]);
  expect(glided).toContainEqual([0, 4, 1]);
  expect(glided).toContainEqual([0, 8, 1]);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [touchAButton] });
  await page.waitForTimeout(120);
  expect((await frame.evaluate(() => window.__inputRegressionCalls)).at(-1)).toEqual([0, 8, 0]);
  expect(await frame.evaluate(() => window.__inputRegressionCalls.some(([, index, value]) => index === 4 && value === 0))).toBe(false);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect.poll(() => frame.evaluate(() => window.__inputRegressionCalls.filter(([, index, value]) => index === 4 && value === 0).length)).toBe(1);
  await cdp.detach();

  // In the immersive player this section is an input/focus owner while its
  // visual children are positioned independently, so its own box can be zero
  // sized even though the canvas and controls are visible. Assert the input
  // surface state rather than the wrapper's layout box.
  const inputSurface = page.locator('section[aria-label^="Game Boy player:"]');
  await expect(inputSurface).toHaveAttribute("data-keyboard-input-surface", "true");
  await page.evaluate(() => {
    const gamepad = { connected: true, index: 0, id: "render-regression-gamepad", mapping: "standard", timestamp: 0, buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })), axes: [0, 0] };
    Object.defineProperty(navigator, "getGamepads", { configurable: true, value: () => [gamepad] });
  });
  await page.waitForTimeout(300);
  const renderCountBeforeIdleGamepad = Number(await inputSurface.getAttribute("data-player-render-count"));
  await page.waitForTimeout(500);
  const renderCountAfterIdleGamepad = Number(await inputSurface.getAttribute("data-player-render-count"));
  expect(renderCountAfterIdleGamepad).toBe(renderCountBeforeIdleGamepad);

  await page.keyboard.down("ArrowUp");
  await expect.poll(() => frame.evaluate(() => window.__inputRegressionCalls.some(([, index, value]) => index === 4 && value === 1))).toBe(true);
  await page.evaluate(() => { window.dispatchEvent(new Event("blur")); window.dispatchEvent(new Event("blur")); window.dispatchEvent(new Event("blur")); });
  await expect.poll(() => frame.evaluate(() => window.__inputRegressionCalls.filter(([, index, value]) => index === 4 && value === 0).length)).toBeGreaterThan(0);
  await page.keyboard.up("ArrowUp");
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await page.getByTestId("immersive-game-menu-toggle").click();
    await expect(page.getByRole("dialog", { name: "Game menu" })).toBeVisible();
    await page.getByRole("button", { name: "Continuar", exact: true }).click();
  }

  const menuToggle = page.getByTestId("immersive-game-menu-toggle");
  const screenRect = () => page.locator('[data-console-screen="gb"] iframe').evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return { x, y, width, height };
  });
  const beforeSettings = await screenRect();
  await menuToggle.click();
  await page.getByRole("button", { name: "Configurar controles", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Configure controls" });
  await expect(dialog).toBeVisible();
  await expect.poll(() => frame.evaluate(() => window.EJS_emulator.paused)).toBe(true);
  expect(await screenRect()).toEqual(beforeSettings);
  const overlayOwnsHit = await dialog.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return element.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
  });
  expect(overlayOwnsHit).toBe(true);

  const leftRow = () => dialog.locator('div[class*="actionRow"]').filter({ hasText: "Left" }).first();
  await leftRow().getByRole("button", { name: "Edit", exact: true }).click();
  await page.keyboard.press("j");
  await expect(leftRow().locator("kbd")).toHaveText("J");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(await page.evaluate(() => (JSON.parse(localStorage.getItem("pixzer:player-controls:local-controls-test-user:gb") ?? "null") ?? {}).left ?? "ArrowLeft")).toBe("ArrowLeft");
  await expect.poll(() => frame.evaluate(() => window.EJS_emulator.paused)).toBe(false);

  await menuToggle.click();
  await page.getByRole("button", { name: "Configurar controles", exact: true }).click();
  const secondDialog = page.getByRole("dialog", { name: "Configure controls" });
  const secondLeftRow = secondDialog.locator('div[class*="actionRow"]').filter({ hasText: "Left" }).first();
  await secondLeftRow.getByRole("button", { name: "Edit", exact: true }).click();
  await page.keyboard.press("j");
  await secondDialog.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(secondDialog).toBeHidden();
  await expect.poll(() => page.evaluate(() => (JSON.parse(localStorage.getItem("pixzer:player-controls:local-controls-test-user:gb") ?? "null") ?? {}).left ?? "ArrowLeft")).toBe("KeyJ");

  const callsBeforeOldKey = await frame.evaluate(() => window.__inputRegressionCalls.length);
  await page.keyboard.press("ArrowLeft");
  expect(await frame.evaluate((start) => window.__inputRegressionCalls.slice(start).some(([, index, value]) => index === 6 && value === 1), callsBeforeOldKey)).toBe(false);
  const callsBeforeNewKey = await frame.evaluate(() => window.__inputRegressionCalls.length);
  await page.keyboard.press("j");
  await expect.poll(() => frame.evaluate((start) => window.__inputRegressionCalls.slice(start).some(([, index, value]) => index === 6 && value === 1), callsBeforeNewKey)).toBe(true);

  for (const mode of ["classic", "transparent", "solo", "modern"]) {
    if (await menuToggle.getAttribute("aria-expanded") !== "true") await menuToggle.click();
    await page.getByLabel("Game Boy skin").selectOption(mode);
    await expect(page.locator(`[data-skin-stage="${mode}"]`)).toBeVisible();
  }
  await expect(page.locator('[data-skin-stage="modern"] [class*="directionalKey"]')).toHaveCount(1);
  await expect(page.locator('[data-skin-stage="modern"] [class*="directionalKey"]')).toHaveText("J");
  await expect(page.locator('button[data-control-action="a"] [class*="buttonPrint"]')).toHaveText("A");
  await expect(page.locator('button[data-control-action="a"] [class*="assignedKey"]')).toHaveText("Z");
  expect(await frame.evaluate(() => window.__inputRegressionInstance === window.EJS_emulator)).toBe(true);
  expect(downloadCount).toBe(1);
  await page.waitForTimeout(500);
  expect(depthErrors).toEqual([]);
  expect(pageErrors.filter((message) => /maximum update depth/i.test(message))).toEqual([]);
  expect(consoleErrors).toEqual([]);
});
