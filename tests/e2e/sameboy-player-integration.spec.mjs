import { readFile } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";

test("Game Boy direct SameBoy engine runs through the isolated pixzer frame and existing controls", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const romPath = path.resolve("artifacts/sameboy-build/game2048/source/2048.gb");
  const rom = await readFile(romPath);
  let downloads = 0;
  const errors = [];
  const diagnostics = [];
  await page.addInitScript(() => {
    window.__sameBoyDiagnostics = [];
    addEventListener("message", (event) => {
      if (event.data?.type === "diagnostic" && event.data?.code === "runtime-error") window.__sameBoyDiagnostics.push(event.data);
    });
  });
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
    if (message.text().includes("[pixzer-player-diagnostic]")) diagnostics.push(message.text());
  });
  page.on("requestfailed", (request) => errors.push(`${request.url()}: ${request.failure()?.errorText ?? "failed"}`));
  await page.route("**/api/games/local-controls-fixture/download", async (route) => {
    downloads += 1;
    await route.fulfill({ status: 200, headers: { "content-type": "application/octet-stream", "content-length": String(rom.byteLength), "cache-control": "no-store" }, body: rom });
  });
  await page.goto("/dev-test/emulator-controls?console=gb");
  const playerHeaders = await page.request.get("http://127.0.0.1:3101/sameboy-frame.html");
  expect(playerHeaders.status()).toBe(200);
  const playerCsp = playerHeaders.headers()["content-security-policy"];
  expect(playerCsp).toContain("script-src 'self' 'wasm-unsafe-eval'");
  expect(playerCsp).toContain("frame-ancestors 'self' http://localhost:3000");
  expect(playerCsp).not.toContain("'unsafe-eval'");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  const iframe = page.locator('iframe[src$="sameboy-frame.html"]');
  await expect(iframe).toBeVisible();
  expect(await iframe.evaluate((element) => ({ origin: new URL(element.src).origin, scriptSandboxed: element.sandbox.contains("allow-scripts"), noForms: !element.sandbox.contains("allow-forms") }))).toEqual({ origin: "http://127.0.0.1:3101", scriptSandboxed: true, noForms: true });
  await expect.poll(async () => page.frames().some((candidate) => /sameboy-frame\.html/.test(candidate.url())) || await page.getByRole("alert").count() > 0, { timeout: 20_000 }).toBe(true);
  if (!page.frames().some((candidate) => /sameboy-frame\.html/.test(candidate.url()))) throw new Error(`Direct player frame failed: ${errors.join(" | ")}`);
  const frame = page.frame({ url: /sameboy-frame\.html/ });
  expect(frame).toBeTruthy();
  await frame?.locator("#status").waitFor({ state: "detached", timeout: 30_000 });
  const screen = page.frameLocator('iframe[src$="sameboy-frame.html"]').locator("#screen");
  const hash = async () => createHash("sha256").update(await screen.screenshot()).digest("hex");
  // The built-in licensed boot ROM animates for several seconds. Wait for that
  // to finish before treating a framebuffer difference as a gameplay response.
  await page.waitForTimeout(6_500);
  const before = await hash();
  const startButton = page.locator('button[data-control-action="start"]');
  await page.keyboard.down("Enter");
  await expect(startButton).toHaveAttribute("data-pressed", "true");
  await page.waitForTimeout(120);
  await expect.poll(() => frame?.evaluate(() => window.__sameBoyRuntime?.getPolledButtons())).toBe(1 << 3);
  const dpad = page.locator('[data-directional-pad="modern"]');
  await dpad.hover({ position: { x: 40, y: 8 } });
  await page.mouse.down();
  await expect.poll(() => frame?.evaluate(() => window.__sameBoyRuntime?.getPolledButtons())).toBe((1 << 3) | (1 << 4));
  await page.mouse.up();
  await expect.poll(() => frame?.evaluate(() => window.__sameBoyRuntime?.getPolledButtons())).toBe(1 << 3);
  await page.keyboard.up("Enter");
  await expect.poll(() => frame?.evaluate(() => window.__sameBoyRuntime?.getPolledButtons())).toBe(0);
  await expect(startButton).toHaveAttribute("data-pressed", "false");
  await page.waitForTimeout(300);
  expect(await hash()).not.toBe(before);

  await page.locator('iframe[src$="sameboy-frame.html"]').evaluate((element) => { window.__sameBoyOriginalFrame = element; });
  for (const skin of ["classic", "transparent", "solo", "modern"]) {
    await page.getByRole("button", { name: "Open game menu" }).click();
    await page.getByLabel("Game Boy skin").selectOption(skin);
    await expect(page.locator('iframe[src$="sameboy-frame.html"]')).toHaveCount(1);
    const sameFrame = await page.locator('iframe[src$="sameboy-frame.html"]').evaluate((element) => window.__sameBoyOriginalFrame === element);
    expect(sameFrame).toBe(true);
  }

  await expect(dpad.locator("[data-pressed=true]")).toHaveCount(0);
  await page.getByRole("button", { name: "Open game menu" }).click();
  await page.getByLabel("Game Boy skin").selectOption("solo");
  await page.getByRole("button", { name: "Open game menu" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Guardar partida" }).evaluate((button) => button.click());
  await expect.poll(async () => page.getByRole("status").textContent(), { timeout: 10_000 }).toMatch(/saved on this device\.|could not keep/i);
  const saveStatus = await page.getByRole("status").textContent();
  if (!saveStatus?.includes("saved on this device.")) {
    const storedDiagnostics = await page.evaluate(() => JSON.parse(sessionStorage.getItem("pixzer-player-diagnostics-v1") ?? "[]"));
    throw new Error(`Integrated local save failed: ${saveStatus}; diagnostics=${JSON.stringify(storedDiagnostics)}; console=${JSON.stringify(diagnostics.filter((entry) => entry.includes("local-save-failed")))}`);
  }
  await page.getByRole("dialog").getByRole("button", { name: "Cargar partida" }).evaluate((button) => button.click());
  await expect(page.getByRole("status")).toContainText(/Local (state|battery) save loaded\./, { timeout: 10_000 });
  await page.getByRole("dialog").getByRole("button", { name: "Close game menu" }).evaluate((button) => button.click());
  expect(await hash()).not.toBe(before);
  expect(downloads).toBe(1);
  expect(errors).toEqual([]);
});

test("direct SameBoy engine starts the pinned licensed GBC fixture in the integrated iframe", async ({ page }) => {
  const fixtureDir = process.env.PIXZER_TEST_ROM_DIR ?? path.join(os.tmpdir(), "pixzer-emulator-test-fixtures");
  const rom = await readFile(path.join(fixtureDir, "gbc-gbhack.gbc"));
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") errors.push(`${message.location().url}: ${message.text()}`); });
  page.on("requestfailed", (request) => errors.push(`${request.url()}: ${request.failure()?.errorText ?? "failed"}`));
  await page.route("**/api/games/local-controls-fixture-gbc/download", async (route) => {
    await route.fulfill({ status: 200, headers: { "content-type": "application/octet-stream", "content-length": String(rom.byteLength), "cache-control": "no-store" }, body: rom });
  });
  await page.goto("/dev-test/emulator-controls?console=gbc");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  const frame = page.frameLocator('iframe[src$="sameboy-frame.html"]');
  const screen = frame.locator("#screen");
  await expect(screen).toBeVisible({ timeout: 20_000 });
  const gbcFrame = page.frame({ url: /sameboy-frame\.html/ });
  expect(gbcFrame).toBeTruthy();
  await expect.poll(async () => screen.evaluate((canvas) => canvas.width * canvas.height), { timeout: 20_000 }).toBeGreaterThanOrEqual(160 * 144);
  await page.waitForTimeout(6_500);
  const before = createHash("sha256").update(await screen.screenshot()).digest("hex");
  await page.keyboard.down("z");
  await page.waitForTimeout(180);
  await expect.poll(() => gbcFrame?.evaluate(() => window.__sameBoyRuntime?.getPolledButtons())).toBe(1 << 8);
  await page.keyboard.up("z");
  await expect.poll(() => gbcFrame?.evaluate(() => window.__sameBoyRuntime?.getPolledButtons())).toBe(0);
  await page.waitForTimeout(350);
  const after = createHash("sha256").update(await screen.screenshot()).digest("hex");
  expect(after).not.toBe(before);
  expect(errors).toEqual([]);
});
