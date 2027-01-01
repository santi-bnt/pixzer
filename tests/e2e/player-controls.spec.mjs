import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";

const fixtureDirectory = path.resolve(
  process.env.PIXZER_TEST_ROM_DIR ??
    path.join(process.env.TEMP ?? "/tmp", "pixzer-emulator-test-fixtures"),
);
const fixturePath = path.join(fixtureDirectory, "gb-2048.gb");

async function waitForPlayerFrame(page) {
  const iframe = page.locator("iframe[title]");
  await expect(iframe).toBeVisible({ timeout: 90_000 });
  await expect.poll(() => page.frames().some((candidate) => /player-frame\.html/.test(candidate.url())), { timeout: 30_000 }).toBe(true);
  const frame = page.frame({ url: /player-frame\.html/ });
  expect(frame).toBeTruthy();
  await expect(page.frameLocator("iframe[title]").locator("#game canvas")).toBeVisible({ timeout: 90_000 });
  return frame;
}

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
  await expect(page.getByRole("heading", { name: "2048", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  const frame = await waitForPlayerFrame(page);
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
    // A physical control has a held interval; keep the trusted pointer down
    // across several core frames before checking the release edge.
    await button.hover();
    await page.mouse.down();
    await expect.poll(async () => (await calls()).slice(before).some(([, index, value]) => index === expectedIndex && value === 1)).toBe(true);
    await page.waitForTimeout(60);
    await page.mouse.up();
    await expect.poll(async () => {
      const recent = (await calls()).slice(before);
      return recent.some(([, index, value]) => index === expectedIndex && value === 1) && recent.some(([, index, value]) => index === expectedIndex && value === 0);
    }).toBe(true);
  };
  const dpadPoint = async (direction) => {
    const pad = page.locator('[data-directional-pad="modern"]').first();
    const rect = await pad.boundingBox();
    expect(rect).toBeTruthy();
    const factors = {
      up: [0.5, 0.12],
      right: [0.88, 0.5],
      down: [0.5, 0.88],
      left: [0.12, 0.5],
    };
    const [x, y] = factors[direction];
    return { x: rect.x + rect.width * x, y: rect.y + rect.height * y };
  };
  const pressDpad = async (direction, expectedIndex) => {
    const before = (await calls()).length;
    const point = await dpadPoint(direction);
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await expect.poll(async () => (await calls()).slice(before).some(([, index, value]) => index === expectedIndex && value === 1)).toBe(true);
    await page.waitForTimeout(60);
    await page.mouse.up();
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
  await pressDpad("right", 7);
  await expect.poll(renderedFrameSignature).not.toBe(boardBeforeRight);
  await pressAndRelease(/^Select/, 2);
  await pressDpad("up", 4);
  await pressDpad("down", 5);
  await pressDpad("left", 6);
  await pressAndRelease(/^A,/, 8);
  await pressAndRelease(/^B,/, 0);

  const rect = await dpadPoint("right");
  const beforeHold = (await calls()).length;
  await page.mouse.move(rect.x, rect.y);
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

  await page.getByTestId("immersive-game-menu-toggle").click();
  await page.getByRole("button", { name: "Configurar controles", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "Configure controls" });
  await expect(panel).toBeVisible();
  const actionRow = (name) => panel.locator('div[class*="actionRow"]').filter({ hasText: name }).first();
  await actionRow("A").getByRole("button", { name: "Edit", exact: true }).click();
  await page.keyboard.press("c");
  await expect(actionRow("A").locator("kbd")).toHaveText("C");
  await panel.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(panel).toBeHidden();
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
  await waitForPlayerFrame(page);
  await page.getByTestId("immersive-game-menu-toggle").click();
  await page.getByRole("button", { name: "Configurar controles", exact: true }).click();
  const persistedPanel = page.getByRole("dialog", { name: "Configure controls" });
  const persistedActionRow = (name) => persistedPanel.locator('div[class*="actionRow"]').filter({ hasText: name }).first();
  await expect(persistedActionRow("A").locator("kbd")).toHaveText("C");

  await persistedActionRow("B").getByRole("button", { name: "Edit", exact: true }).click();
  await page.keyboard.press("c");
  await expect(persistedPanel.getByRole("alert")).toContainText("C is already assigned to A");
  await expect.poll(() => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "{}").b, storageKey)).toBe("KeyX");

  await persistedPanel.getByRole("button", { name: "Restore defaults" }).click();
  await expect(persistedActionRow("A").locator("kbd")).toHaveText("Z");
  await persistedPanel.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(persistedPanel).toBeHidden();
  await page.reload();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await waitForPlayerFrame(page);
  await page.getByTestId("immersive-game-menu-toggle").click();
  await page.getByRole("button", { name: "Configurar controles", exact: true }).click();
  const reloadedPanel = page.getByRole("dialog", { name: "Configure controls" });
  const reloadedActionRow = (name) => reloadedPanel.locator('div[class*="actionRow"]').filter({ hasText: name }).first();
  await expect(reloadedActionRow("A").locator("kbd")).toHaveText("Z");
  await expect.poll(() => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "{}").a, storageKey)).toBe("KeyZ");
});
