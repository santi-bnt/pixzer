import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";

const fixtureDirectory = path.resolve(
  process.env.PIXZER_TEST_ROM_DIR ??
    path.join(process.env.TEMP ?? "/tmp", "pixzer-emulator-test-fixtures"),
);
const fixturePath = path.join(fixtureDirectory, "gb-2048.gb");

test("real player UI controls, held release, remapping and responsive canvas", async ({ page }, testInfo) => {
  const fixture = await readFile(fixturePath);
  expect(fixture.byteLength).toBe(32_768);
  await page.addInitScript(() => {
    if (sessionStorage.getItem("pixzer-controls-test-initialized") === "1") return;
    localStorage.clear();
    sessionStorage.setItem("pixzer-controls-test-initialized", "1");
  });
  await page.route("**/api/games/local-controls-fixture/download", async (route) => {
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
  await page.goto("/dev-test/emulator-controls");
  await expect(page.getByRole("heading", { name: "Local emulator controls check" })).toBeVisible();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByText("Game running.", { exact: false })).toBeVisible({ timeout: 90_000 });

  const frame = page.frame({ url: /player-frame\.html/ });
  expect(frame).toBeTruthy();
  const canvas = frame.locator("#game canvas");
  await expect(canvas).toBeVisible();
  const renderedColorCount = async () => {
    const screenshot = await canvas.screenshot({ type: "png" });
    return frame.evaluate(async (base64) => {
      const binary = atob(base64);
      const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const sample = new OffscreenCanvas(24, 24);
      const context = sample.getContext("2d", { willReadFrequently: true });
      if (!context) return 0;
      context.drawImage(bitmap, 0, 0, 24, 24);
      bitmap.close();
      const pixels = context.getImageData(0, 0, 24, 24).data;
      const colors = new Set();
      for (let i = 0; i < pixels.length; i += 4) {
        colors.add(`${pixels[i] >> 4},${pixels[i + 1] >> 4},${pixels[i + 2] >> 4}`);
      }
      return colors.size;
    }, screenshot.toString("base64"));
  };
  await expect.poll(renderedColorCount).toBeGreaterThan(1);
  const renderedFrameSignature = async () => {
    const screenshot = await canvas.screenshot({ type: "png" });
    return frame.evaluate(async (base64) => {
      const binary = atob(base64);
      const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const sample = new OffscreenCanvas(24, 24);
      const context = sample.getContext("2d", { willReadFrequently: true });
      if (!context) return "no-context";
      context.drawImage(bitmap, 0, 0, 24, 24);
      bitmap.close();
      const pixels = context.getImageData(0, 0, 24, 24).data;
      let hash = 2166136261;
      for (const value of pixels) hash = Math.imul(hash ^ value, 16777619);
      return (hash >>> 0).toString(16);
    }, screenshot.toString("base64"));
  };

  await frame.evaluate(() => {
    const manager = window.EJS_emulator?.gameManager;
    if (!manager) throw new Error("emulator-game-manager-unavailable");
    window.__observedControlCalls = [];
    const original = manager.simulateInput.bind(manager);
    manager.simulateInput = (...args) => {
      window.__observedControlCalls.push(args);
      return original(...args);
    };
  });

  const calls = () => frame.evaluate(() => window.__observedControlCalls ?? []);
  const pressAndRelease = async (name, expectedIndex) => {
    const before = (await calls()).length;
    const button = page.getByRole("button", { name: new RegExp(name) }).first();
    // Use an ordinary fast trusted mouse click. The player must turn it into a
    // frame-sampleable pulse and deliver both edges to the core.
    await button.click();
    await expect.poll(async () => (await calls()).slice(before).some(([, index, value]) => index === expectedIndex && value === 1)).toBe(true);
    await expect.poll(async () => {
      const recent = (await calls()).slice(before);
      return recent.some(([, index, value]) => index === expectedIndex && value === 1) && recent.some(([, index, value]) => index === expectedIndex && value === 0);
    }).toBe(true);
  };

  // Playwright mouse clicks create trusted pointer events against the actual React buttons.
  const titleScreen = await renderedFrameSignature();
  await pressAndRelease(/^Start/, 3);
  await expect.poll(renderedFrameSignature).not.toBe(titleScreen);
  const boardBeforeRight = await renderedFrameSignature();
  await pressAndRelease(/^Move right/, 7);
  await expect.poll(renderedFrameSignature).not.toBe(boardBeforeRight);
  await pressAndRelease(/^Select/, 2);
  await pressAndRelease(/^Move up/, 4);
  await pressAndRelease(/^Move down/, 5);
  await pressAndRelease(/^Move left/, 6);
  await pressAndRelease(/^A,/, 8);
  await pressAndRelease(/^B,/, 0);

  const right = page.getByRole("button", { name: /^Move right/ }).first();
  const rect = await right.boundingBox();
  expect(rect).toBeTruthy();
  const beforeHold = (await calls()).length;
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
  await page.mouse.down();
  await expect.poll(async () => (await calls()).slice(beforeHold).some(([, index, value]) => index === 7 && value === 1)).toBe(true);
  await page.waitForTimeout(250);
  expect((await calls()).slice(beforeHold).some(([, index, value]) => index === 7 && value === 0)).toBe(false);
  await page.mouse.up();
  await expect.poll(async () => (await calls()).slice(beforeHold).some(([, index, value]) => index === 7 && value === 0)).toBe(true);

  const responsiveEvidence = [];
  for (const width of [320, 375, 390, 1440]) {
    await page.setViewportSize({ width, height: width < 600 ? 844 : 960 });
    const layout = await page.evaluate(() => ({
      viewportWidth: innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      bodyWidth: document.body.scrollWidth,
    }));
    const canvasGeometry = await frame.evaluate(() => {
      const canvasElement = document.querySelector("#game canvas");
      const parent = document.querySelector("#game");
      if (!canvasElement || !parent) return null;
      const rect = canvasElement.getBoundingClientRect();
      const parentRect = parent.getBoundingClientRect();
      return {
        bitmapWidth: canvasElement.width,
        bitmapHeight: canvasElement.height,
        cssWidth: rect.width,
        cssHeight: rect.height,
        ratio: rect.width / rect.height,
        parentWidth: parentRect.width,
        parentHeight: parentRect.height,
        fullyVisible: rect.left >= parentRect.left - 1 && rect.top >= parentRect.top - 1 && rect.right <= parentRect.right + 1 && rect.bottom <= parentRect.bottom + 1,
        imageRendering: getComputedStyle(canvasElement).imageRendering,
        objectFit: getComputedStyle(canvasElement).objectFit,
      };
    });
    expect(layout.documentWidth, `page should not overflow at ${width}px`).toBeLessThanOrEqual(width);
    expect(layout.bodyWidth, `body should not overflow at ${width}px`).toBeLessThanOrEqual(width);
    expect(canvasGeometry).toBeTruthy();
    expect(Math.abs(canvasGeometry.ratio - 160 / 144), `GB canvas ratio at ${width}px`).toBeLessThan(0.02);
    expect(canvasGeometry.fullyVisible, `whole GB canvas visible at ${width}px`).toBe(true);
    expect(canvasGeometry.imageRendering).toBe("pixelated");
    expect(canvasGeometry.bitmapWidth / canvasGeometry.bitmapHeight).toBeCloseTo(160 / 144, 1);
    responsiveEvidence.push({ width, layout, canvas: canvasGeometry });
    await page.screenshot({ path: testInfo.outputPath(`player-controls-${width}.png`), fullPage: true });
  }
  console.info("Game Boy responsive canvas evidence", JSON.stringify(responsiveEvidence));
  await testInfo.attach("gb-responsive-canvas.json", {
    body: JSON.stringify(responsiveEvidence, null, 2),
    contentType: "application/json",
  });

  await page.getByRole("button", { name: "Configure controls" }).click();
  const panel = page.getByRole("region", { name: "Configure controls" });
  await expect(panel).toBeVisible();
  const actionButton = panel.getByRole("button", { name: /^A\s/ });
  await actionButton.click();
  await page.keyboard.press("c");
  await expect(panel.getByRole("button", { name: /^A\s+C$/ })).toBeVisible();
  const storageKey = "pixzer:player-controls:local-controls-test-user:gb";
  await expect.poll(() => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "{}").a, storageKey)).toBe("KeyC");

  // Gameplay keyboard input is intentionally scoped to the player surface.
  // Restore iframe focus after editing the mapping before asserting the key.
  await canvas.click();
  const remappedCallStart = (await calls()).length;
  await page.keyboard.press("c");
  await expect.poll(async () => (await calls()).slice(remappedCallStart).some(([, index, value]) => index === 8 && value === 1)).toBe(true);
  await expect.poll(async () => (await calls()).slice(remappedCallStart).some(([, index, value]) => index === 8 && value === 0)).toBe(true);

  await page.reload();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByText("Game running.", { exact: false })).toBeVisible({ timeout: 90_000 });
  await page.getByRole("button", { name: "Configure controls" }).click();
  const persistedPanel = page.getByRole("region", { name: "Configure controls" });
  await expect(persistedPanel.getByRole("button", { name: /^A\s+C$/ })).toBeVisible();

  const bButton = persistedPanel.getByRole("button", { name: /^B\s/ });
  await bButton.click();
  await page.keyboard.press("c");
  await expect(persistedPanel.getByRole("alert")).toContainText("C is already assigned to A");
  await expect.poll(() => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "{}").b, storageKey)).toBe("KeyX");

  await persistedPanel.getByRole("button", { name: "Restore defaults" }).click();
  await expect(persistedPanel.getByRole("button", { name: /^A\s+Z$/ })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByText("Game running.", { exact: false })).toBeVisible({ timeout: 90_000 });
  await page.getByRole("button", { name: "Configure controls" }).click();
  const reloadedPanel = page.getByRole("region", { name: "Configure controls" });
  await expect(reloadedPanel.getByRole("button", { name: /^A\s+Z$/ })).toBeVisible();
  await expect.poll(() => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "{}").a, storageKey)).toBe("KeyZ");
});
