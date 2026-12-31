import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";

const fixtureDirectory = path.resolve(
  process.env.PIXZER_TEST_ROM_DIR ??
    path.join(process.env.TEMP ?? "/tmp", "pixzer-emulator-test-fixtures"),
);

async function dragTouch(client, box, dx, dy) {
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y, id: 1 }] });
  await client.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + dx, y: y + dy, id: 1 }] });
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

async function selectClassicAndVerifyFrame(page, consoleId, label) {
  const shell = page.locator(`[data-console-shell='${consoleId}']`);
  const screen = shell.locator("[data-console-screen]");
  const before = await screen.boundingBox();
  await page.getByTestId("immersive-game-menu-toggle").click();
  await page.getByRole("combobox", { name: label }).selectOption("classic");
  await expect(shell).toHaveAttribute("data-visual-mode", "classic");
  const after = await screen.boundingBox();
  expect(after.x).toBeCloseTo(before.x, 0);
  expect(after.y).toBeCloseTo(before.y, 0);
  expect(after.width).toBeCloseTo(before.width, 0);
  expect(after.height).toBeCloseTo(before.height, 0);
  const frame = await screen.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      borders: [style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth],
      color: style.borderTopColor,
      unwantedDecorations: document.querySelectorAll(".classicVectorArt circle, .classicVectorArt path, [class*='photoPowerLed']").length,
    };
  });
  expect(frame.borders).toEqual(["8px", "8px", "8px", "8px"]);
  expect(frame.color).toBe("rgb(17, 19, 23)");
  expect(frame.unwantedDecorations).toBe(0);
}

async function selectModernSkin(page, label) {
  await page.getByTestId("immersive-game-menu-toggle").click();
  await page.getByRole("combobox", { name: label }).selectOption("modern");
}

test("Game Boy control layout supports touch drag, persistence, skin changes, orientation, and reset", async ({ browser }) => {
  test.setTimeout(120_000);
  const rom = await readFile(path.join(fixtureDirectory, "gb-2048.gb"));
  const gbcRom = await readFile(path.join(fixtureDirectory, "gbc-gbhack.gbc"));
  const context = await browser.newContext({ baseURL: process.env.PIXZER_CONTROLS_BASE_URL ?? "http://localhost:3200", viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await context.route("**/api/games/**/download**", async (route) => {
    const body = route.request().url().includes("local-controls-fixture-gbc") ? gbcRom : rom;
    await route.fulfill({
      status: 200,
      headers: { "content-type": "application/octet-stream", "content-length": String(body.byteLength), "cache-control": "no-store" },
      body,
    });
  });
  try {
    await page.goto("/dev-test/emulator-controls?console=gb");
    await expect(page.locator("[data-player-hydrated]")).toHaveAttribute("data-player-hydrated", "true");
    await expect(page.getByRole("button", { name: "Play", exact: true })).toBeEnabled();
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await expect(page.locator("[data-console-shell='gb'] iframe")).toBeVisible({ timeout: 90_000 });
    const controls = page.locator("[data-console-shell='gb'] [data-layout-control]");
    await expect(controls).toHaveCount(5);
    const dpad = page.locator("[data-console-shell='gb'] [data-control-action='dpad']");

    await page.getByTestId("immersive-game-menu-toggle").click();
    await page.getByRole("button", { name: "Customize controls" }).click();
    const dpadHandle = page.locator("[data-control-layout-handle='dpad']");
    const original = await dpadHandle.boundingBox();
    expect(original).toBeTruthy();
    const client = await context.newCDPSession(page);
    await dragTouch(client, original, 22, 14);
    await expect.poll(async () => (await dpadHandle.boundingBox()).x).toBeGreaterThan(original.x + 10);
    const beforeResize = await dpadHandle.boundingBox();
    await dragTouch(client, await dpadHandle.locator("[data-resize-handle]").boundingBox(), 18, 0);
    await expect.poll(async () => (await dpadHandle.boundingBox()).width).toBeGreaterThan(beforeResize.width + 4);
    await page.getByTestId("control-layout-save").click();
    const storageKey = "pixzer:gameboy-control-layout:local-controls-test-user";
    const portraitLayout = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "null"), storageKey);
    expect(portraitLayout.portrait.dpad.dx).toBeGreaterThan(0);

    const savedDpad = await dpad.boundingBox();
    await page.reload();
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await expect(page.locator("[data-console-shell='gb'] iframe")).toBeVisible({ timeout: 90_000 });
    await expect.poll(async () => (await dpad.boundingBox()).x).toBeCloseTo(savedDpad.x, 0);

    const gbcPage = await context.newPage();
    await gbcPage.goto("/dev-test/emulator-controls?console=gbc");
    await expect(gbcPage.locator("[data-player-hydrated]")).toHaveAttribute("data-player-hydrated", "true");
    await gbcPage.getByRole("button", { name: "Play", exact: true }).click();
    await expect(gbcPage.locator("[data-console-shell='gbc'] iframe")).toBeVisible({ timeout: 90_000 });
    const gbcDpad = gbcPage.locator("[data-console-shell='gbc'] [data-layout-control='dpad']");
    await expect.poll(async () => (await gbcDpad.boundingBox()).x).toBeCloseTo(savedDpad.x, 0);
    await selectClassicAndVerifyFrame(gbcPage, "gbc", "Game Boy Color skin");
    await gbcPage.setViewportSize({ width: 844, height: 390 });
    await expect(gbcPage.locator("[data-console-shell='gbc']")).toHaveAttribute("data-skin-orientation", "landscape");
    await selectModernSkin(gbcPage, "Game Boy Color skin");
    await selectClassicAndVerifyFrame(gbcPage, "gbc", "Game Boy Color skin");
    const gbcLandscapeFrame = await gbcPage.locator("[data-console-shell='gbc'] [data-console-screen]").evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        borders: [style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth],
        unwantedDecorations: document.querySelectorAll(".classicVectorArt circle, .classicVectorArt path, [class*='photoPowerLed']").length,
      };
    });
    expect(gbcLandscapeFrame.borders).toEqual(["8px", "8px", "8px", "8px"]);
    expect(gbcLandscapeFrame.unwantedDecorations).toBe(0);
    await gbcPage.close();

    const beforeSkinChange = await Promise.all(["dpad", "a", "b", "start", "select"].map(async (id) => page.locator(`[data-console-shell='gb'] [data-layout-control='${id}']`).boundingBox()));
    await selectClassicAndVerifyFrame(page, "gb", "Game Boy skin");
    const afterSkinChange = await Promise.all(["dpad", "a", "b", "start", "select"].map(async (id) => page.locator(`[data-console-shell='gb'] [data-layout-control='${id}']`).boundingBox()));
    for (let index = 0; index < beforeSkinChange.length; index += 1) {
      expect(afterSkinChange[index].x).toBeCloseTo(beforeSkinChange[index].x, 0);
      expect(afterSkinChange[index].y).toBeCloseTo(beforeSkinChange[index].y, 0);
    }

    await page.setViewportSize({ width: 844, height: 390 });
    await expect(page.locator("[data-console-shell='gb']")).toHaveAttribute("data-skin-orientation", "landscape");
    await selectModernSkin(page, "Game Boy skin");
    await selectClassicAndVerifyFrame(page, "gb", "Game Boy skin");
    const gbLandscapeFrame = await page.locator("[data-console-shell='gb'] [data-console-screen]").evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        borders: [style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth],
        unwantedDecorations: document.querySelectorAll(".classicVectorArt circle, .classicVectorArt path, [class*='photoPowerLed']").length,
      };
    });
    expect(gbLandscapeFrame.borders).toEqual(["8px", "8px", "8px", "8px"]);
    expect(gbLandscapeFrame.unwantedDecorations).toBe(0);
    const landscapeDefault = await dpad.boundingBox();
    await page.getByTestId("immersive-game-menu-toggle").click();
    await page.getByRole("button", { name: "Customize controls" }).click();
    const landscapeHandle = page.locator("[data-control-layout-handle='dpad']");
    await dragTouch(client, await landscapeHandle.boundingBox(), 16, 12);
    await page.getByTestId("control-layout-save").click();
    const bothOrientations = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "null"), storageKey);
    expect(bothOrientations.landscape.dpad.dx).toBeGreaterThan(0);
    expect(bothOrientations.portrait.dpad.dx).toBeGreaterThan(0);

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator("[data-console-shell='gb']")).toHaveAttribute("data-skin-orientation", "portrait");
    await expect.poll(async () => (await dpad.boundingBox()).x).toBeCloseTo(savedDpad.x, 0);
    await page.setViewportSize({ width: 844, height: 390 });
    await expect.poll(async () => (await dpad.boundingBox()).x).toBeGreaterThan(landscapeDefault.x + 8);

    await page.getByTestId("immersive-game-menu-toggle").click();
    await page.getByRole("button", { name: "Customize controls" }).click();
    await page.getByTestId("control-layout-reset").click();
    await page.getByTestId("control-layout-save").click();
    const resetLayout = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "null"), storageKey);
    expect(Object.values(resetLayout.portrait).every((item) => item.dx === 0 && item.dy === 0 && item.scale === 1)).toBe(true);
    expect(Object.values(resetLayout.landscape).every((item) => item.dx === 0 && item.dy === 0 && item.scale === 1)).toBe(true);
  } finally {
    await context.close();
  }
});
