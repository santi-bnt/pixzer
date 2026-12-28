import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";

const fixtureDirectory = path.resolve(
  process.env.PIXZER_TEST_ROM_DIR ??
    path.join(process.env.TEMP ?? "/tmp", "pixzer-emulator-test-fixtures"),
);
const fixtures = [
  { console: "gb", file: "gb-2048.gb", ratio: 160 / 144 },
  { console: "gbc", file: "gbc-gbhack.gbc", ratio: 160 / 144 },
  { console: "gba", file: "gba-rkanoid.gba", ratio: 3 / 2 },
  { console: "nds", file: "nds-pongds.nds", ratio: 2 / 3 },
  { console: "n64", file: "n64-pips-pong.z64", ratio: 4 / 3 },
];

for (const fixtureInfo of fixtures) {
  test(`${fixtureInfo.console.toUpperCase()} switches view without restarting the core or refetching its ROM`, async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    const fixture = await readFile(path.join(fixtureDirectory, fixtureInfo.file));
    let downloadCount = 0;
    const gameId = fixtureInfo.console === "gb" ? "local-controls-fixture" : `local-controls-fixture-${fixtureInfo.console}`;
    await page.addInitScript(() => {
      if (sessionStorage.getItem("pixzer-player-view-test-initialized") === "1") return;
      localStorage.clear();
      sessionStorage.setItem("pixzer-player-view-test-initialized", "1");
    });
    await page.route(`**/api/games/${gameId}/download`, async (route) => {
      downloadCount += 1;
      await route.fulfill({ status: 200, headers: { "content-type": "application/octet-stream", "content-length": String(fixture.byteLength), "cache-control": "no-store" }, body: fixture });
    });

    await page.goto(`/dev-test/emulator-controls?console=${fixtureInfo.console}`);
    const appShell = page.locator("[data-app-shell-view]");
    await expect(appShell).toHaveAttribute("data-app-shell-view", "full");
    await expect(page.getByRole("heading", { name: "Local emulator controls check" })).toBeVisible();
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await expect(page.getByText("Game running.", { exact: false })).toBeVisible({ timeout: 90_000 });
    const frameElement = page.locator("iframe[title]");
    const frame = page.frame({ url: /player-frame\.html/ });
    expect(frame).toBeTruthy();
    await expect(frameElement).toBeVisible();
    await frame.evaluate(() => { window.__viewProbeInstance = window.EJS_emulator; });

    const layoutEvidence = [];
    for (const width of [320, 375, 390, 1440]) {
      await page.setViewportSize({ width, height: width < 600 ? 844 : 960 });
      if (width < 600) await expect(appShell.locator(":scope > nav")).toBeHidden();
      const bounds = await frameElement.boundingBox();
      const canvasBounds = await frame.locator("canvas").boundingBox();
      const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(bounds).toBeTruthy();
      expect(canvasBounds).toBeTruthy();
      expect(pageWidth, `${fixtureInfo.console} full interface overflow at ${width}px`).toBeLessThanOrEqual(width);
      expect(Math.abs(bounds.width / bounds.height - fixtureInfo.ratio), `${fixtureInfo.console} iframe ratio at ${width}px`).toBeLessThan(0.03);
      const overlappingControls = await page.locator(`[data-console-shell='${fixtureInfo.console}'] button`).evaluateAll((buttons, frameBox) => {
        const visibleButtons = buttons.filter((button) => button.getClientRects().length > 0);
        return visibleButtons.map((button) => {
          const box = button.getBoundingClientRect();
          return { label: button.getAttribute("aria-label"), box: { x: box.x, y: box.y, width: box.width, height: box.height }, screenBox: frameBox, overlap: box.left < frameBox.x + frameBox.width && box.right > frameBox.x && box.top < frameBox.y + frameBox.height && box.bottom > frameBox.y };
        }).filter((entry) => entry.overlap);
      }, canvasBounds);
      expect(overlappingControls, `${fixtureInfo.console} physical controls overlap the game screen at ${width}px`).toEqual([]);
      const overlaidControls = await page.locator(`[data-console-shell='${fixtureInfo.console}'] button`).evaluateAll((buttons) => {
        const controls = buttons
          .filter((button) => button.getClientRects().length > 0 && !button.getAttribute("aria-label")?.startsWith("Move "))
          .map((button) => ({ label: button.getAttribute("aria-label"), rect: button.getBoundingClientRect() }));
        const utilities = controls.filter(({ label }) => /^(Start|Select)/.test(label ?? ""));
        const overlaps = [];
        for (const first of utilities) {
          for (const second of controls) {
            if (first === second) continue;
            if (first.rect.left < second.rect.right && first.rect.right > second.rect.left && first.rect.top < second.rect.bottom && first.rect.bottom > second.rect.top) {
              overlaps.push([first.label, second.label]);
            }
          }
        }
        return overlaps;
      });
      expect(overlaidControls, `${fixtureInfo.console} controls overlap each other at ${width}px`).toEqual([]);
      await page.locator(`[data-console-shell='${fixtureInfo.console}']`).screenshot({ path: testInfo.outputPath(`${fixtureInfo.console}-hardware-full-${width}.png`) });
      layoutEvidence.push({ width, frame: bounds, pageWidth });
      if (width === 390 || width === 1440) {
        for (const theme of ["light", "dark"]) {
          await page.emulateMedia({ colorScheme: theme });
          await page.waitForFunction((value) => document.documentElement.dataset.theme === value, theme);
          await page.screenshot({ path: testInfo.outputPath(`${fixtureInfo.console}-${theme}-interface-completa-${width}.png`), fullPage: true });
        }
        expect(await frame.evaluate(() => window.__viewProbeInstance === window.EJS_emulator)).toBe(true);
      }
    }

    const shellColor = page.getByTestId("console-shell-color");
    const classicColor = await shellColor.inputValue();
    expect(classicColor).toBe(({ gb: "classic", gbc: "teal", gba: "indigo", nds: "silver", n64: "gray" })[fixtureInfo.console]);
    const shell = page.locator(`[data-console-shell='${fixtureInfo.console}']`);
    const defaultBodyColor = await shell.evaluate((element) => getComputedStyle(element).getPropertyValue("--device-body").trim());
    await shellColor.selectOption({ index: 1 });
    const selectedShellColor = await shellColor.inputValue();
    await expect(shell).toHaveAttribute("data-shell-color", selectedShellColor);
    const alternateBodyColor = await shell.evaluate((element) => getComputedStyle(element).getPropertyValue("--device-body").trim());
    expect(alternateBodyColor).not.toBe(defaultBodyColor);
    expect(downloadCount).toBe(1);
    expect(await frame.evaluate(() => window.__viewProbeInstance === window.EJS_emulator)).toBe(true);
    await page.emulateMedia({ colorScheme: "dark" });
    await page.waitForFunction(() => document.documentElement.dataset.theme === "dark");
    expect(await shell.evaluate((element) => getComputedStyle(element).getPropertyValue("--device-body").trim())).toBe(alternateBodyColor);
    await shell.screenshot({ path: testInfo.outputPath(`${fixtureInfo.console}-hardware-alternate-color-${selectedShellColor}.png`) });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Solo juego", exact: true }).click();
    await expect(page.locator("[data-console-shell='solo']")).toBeVisible();
    await expect(appShell).toHaveAttribute("data-app-shell-view", "solo");
    await expect(page.getByRole("heading", { name: "Local emulator controls check" })).toBeHidden();
    await expect(page.locator("header")).toBeHidden();
    await expect(page.locator("footer")).toBeHidden();
    await expect(appShell.locator(":scope > nav")).toBeHidden();
    await expect(page.getByRole("button", { name: "Controles táctiles" })).toBeVisible();
    expect(downloadCount).toBe(1);
    expect(await frame.evaluate(() => window.__viewProbeInstance === window.EJS_emulator)).toBe(true);
    expect(await frameElement.evaluate((element) => element === element.ownerDocument.querySelector("iframe[title]") && element.isConnected)).toBe(true);
    expect(await frameElement.evaluate((element) => element.getAttribute("src"))).toContain("player-frame.html");
    expect(await page.evaluate((consoleName) => localStorage.getItem(`pixzer:player-view:local-controls-test-user:${consoleName}`), fixtureInfo.console)).toBe("solo");
    expect(await page.evaluate((consoleName) => localStorage.getItem(`pixzer:console-shell-color:local-controls-test-user:${consoleName}`), fixtureInfo.console)).toBe(selectedShellColor);

    for (const width of [320, 375, 390, 1440]) {
      await page.setViewportSize({ width, height: width < 600 ? 844 : 960 });
      const bounds = await frameElement.boundingBox();
      const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(bounds).toBeTruthy();
      expect(pageWidth, `${fixtureInfo.console} solo view overflow at ${width}px`).toBeLessThanOrEqual(width);
      expect(Math.abs(bounds.width / bounds.height - fixtureInfo.ratio), `${fixtureInfo.console} solo ratio at ${width}px`).toBeLessThan(0.03);
      await page.locator("[data-console-shell='solo']").screenshot({ path: testInfo.outputPath(`${fixtureInfo.console}-hardware-solo-${width}.png`) });
      if (width === 390 || width === 1440) {
        for (const theme of ["light", "dark"]) {
          await page.emulateMedia({ colorScheme: theme });
          await page.waitForFunction((value) => document.documentElement.dataset.theme === value, theme);
          await page.screenshot({ path: testInfo.outputPath(`${fixtureInfo.console}-${theme}-solo-juego-${width}.png`), fullPage: true });
        }
        expect(await frame.evaluate(() => window.__viewProbeInstance === window.EJS_emulator)).toBe(true);
      }
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Controles táctiles" }).click();
    const inputCalls = await frame.evaluate(() => {
      const manager = window.EJS_emulator?.gameManager;
      if (!manager) throw new Error("emulator-game-manager-unavailable");
      window.__viewInputs = [];
      const original = manager.simulateInput.bind(manager);
      manager.simulateInput = (...args) => { window.__viewInputs.push(args); return original(...args); };
      return window.__viewInputs;
    });
    expect(inputCalls).toEqual([]);
    const rightButton = page.getByRole("button", { name: /^Move right/ }).first();
    await expect(rightButton).toBeVisible();
    await rightButton.click();
    await expect.poll(() => frame.evaluate(() => window.__viewInputs?.some(([, index, value]) => index === 7 && value === 1))).toBe(true);
    await expect.poll(() => frame.evaluate(() => window.__viewInputs?.some(([, index, value]) => index === 7 && value === 0))).toBe(true);
    expect(downloadCount).toBe(1);

    await page.getByRole("button", { name: "Menú del juego" }).click();
    await page.getByRole("button", { name: "Interfaz completa", exact: true }).last().click();
    await expect(page.locator(`[data-console-shell='${fixtureInfo.console}']`)).toBeVisible();
    await expect(appShell).toHaveAttribute("data-app-shell-view", "full");
    await expect(page.getByRole("heading", { name: "Local emulator controls check" })).toBeVisible();
    expect(await frame.evaluate(() => window.__viewProbeInstance === window.EJS_emulator)).toBe(true);
    expect(downloadCount).toBe(1);

    await testInfo.attach(`${fixtureInfo.console}-view-layout.json`, {
      body: JSON.stringify({ console: fixtureInfo.console, layoutEvidence, romRequestsDuringModeChanges: downloadCount }, null, 2),
      contentType: "application/json",
    });
    await page.reload();
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await expect(page.getByText("Game running.", { exact: false })).toBeVisible({ timeout: 90_000 });
    await expect(page.getByRole("button", { name: "Solo juego", exact: true })).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator(`[data-console-shell='${fixtureInfo.console}']`)).toBeVisible();
    expect(await page.evaluate((consoleName) => localStorage.getItem(`pixzer:player-view:local-controls-test-user:${consoleName}`), fixtureInfo.console)).toBe("full");
    await expect(page.getByTestId("console-shell-color")).toHaveValue(selectedShellColor);
    expect(downloadCount).toBe(2);
  });
}
