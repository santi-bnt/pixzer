import { readFile } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";

test("shows temporary SameBoy startup stages in Technical details", async ({ page }) => {
  const rom = await readFile(path.resolve("artifacts/sameboy-build/game2048/source/2048.gb"));
  await page.route("**/api/games/local-controls-fixture/download", async (route) => {
    await route.fulfill({ status: 200, headers: { "content-type": "application/octet-stream", "content-length": String(rom.byteLength), "cache-control": "no-store" }, body: rom });
  });
  await page.route("http://127.0.0.1:3101/sameboy/sameboy-runtime.mjs", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1_200));
    await route.continue();
  });
  await page.goto("/dev-test/emulator-controls?console=gb&pixzerSameBoyDiag=1");
  await page.getByTestId("player-technical-details").locator("summary").click();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  const diagnostic = page.getByTestId("sameboy-startup-diagnostic");
  await expect(diagnostic).toBeVisible();
  await expect.poll(() => diagnostic.textContent()).toContain("Inicialización de WebAssembly");
  await expect(diagnostic).toContainText("Tiempo transcurrido:");
  await expect.poll(() => page.frames().some((candidate) => /sameboy-frame\.html/.test(candidate.url())), { timeout: 20_000 }).toBe(true);
  const frame = page.frame({ url: /sameboy-frame\.html/ });
  await frame?.locator("#status").waitFor({ state: "detached", timeout: 30_000 });
});

test("a pending iOS-style audio resume does not block SameBoy launch or frames", async ({ page }) => {
  const rom = await readFile(path.resolve("artifacts/sameboy-build/game2048/source/2048.gb"));
  await page.addInitScript(() => {
    window.__sameBoyAudioEvents = [];
    window.__sameBoyGestureAudioPlays = [];
    window.addEventListener("message", (event) => {
      if (event.data?.type === "diagnostic" && event.data?.code === "operation") window.__sameBoyAudioEvents.push(event.data);
    });
    Object.defineProperty(window, "Audio", {
      configurable: true,
      value: class extends EventTarget {
        src = "";
        preload = "";
        volume = 1;
        play() { window.__sameBoyGestureAudioPlays.push({ active: navigator.userActivation.isActive, src: this.src, volume: this.volume }); return Promise.resolve(); }
        pause() {}
        removeAttribute(name) { if (name === "src") this.src = ""; }
        load() {}
      },
    });
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      value: class {
        state = "suspended";
        currentTime = 0;
        destination = {};
        listeners = [];
        constructor() { window.__sameBoyAudioContext = this; window.__sameBoyAudioContextCreates = (window.__sameBoyAudioContextCreates ?? 0) + 1; this.resumeCalls = 0; this.resumeRejectors = []; }
        addEventListener(type, listener) { if (type === "statechange") this.listeners.push(listener); }
        resume() { this.resumeCalls += 1; return new Promise((_resolve, reject) => this.resumeRejectors.push(reject)); }
        rejectResume(index) { this.resumeRejectors[index]?.(new DOMException("Playback was blocked", "NotAllowedError")); }
        setState(state) { this.state = state; for (const listener of this.listeners) listener(); }
        createBuffer(_channels, frames, sampleRate) { return { duration: frames / sampleRate, getChannelData: () => new Float32Array(frames) }; }
        createBufferSource() { return { connect() {}, start() {}, disconnect() {}, onended: null }; }
      },
    });
  });
  await page.route("**/api/games/local-controls-fixture/download", async (route) => {
    await route.fulfill({ status: 200, headers: { "content-type": "application/octet-stream", "content-length": String(rom.byteLength), "cache-control": "no-store" }, body: rom });
  });
  await page.goto("/dev-test/emulator-controls?console=gb&pixzerSameBoyDiag=1");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__sameBoyGestureAudioPlays.length)).toBe(1);
  expect(await page.evaluate(() => window.__sameBoyGestureAudioPlays[0])).toMatchObject({ active: true, volume: 1 });
  expect(await page.evaluate(() => window.__sameBoyGestureAudioPlays[0].src.startsWith("blob:"))).toBe(true);
  const iframe = page.locator('iframe[src$="sameboy-frame.html"]');
  await expect(iframe).toBeVisible();
  expect(await iframe.getAttribute("allow")).toContain("autoplay");
  expect(await iframe.getAttribute("sandbox")).toContain("allow-scripts allow-same-origin");
  await expect.poll(() => page.frames().some((candidate) => /sameboy-frame\.html/.test(candidate.url())), { timeout: 20_000 }).toBe(true);
  const frame = page.frame({ url: /sameboy-frame\.html/ });
  if (!frame) throw new Error("SameBoy iframe did not attach");
  await frame.locator("#status").waitFor({ state: "detached", timeout: 30_000 });
  await expect(page.locator('[data-console-shell="gb"]')).not.toContainText("pixzer");
  const audioButton = frame.locator("#audio-enable");
  await expect(audioButton).toBeHidden();
  expect(await frame.evaluate(() => window.__sameBoyAudioContextCreates)).toBe(1);
  await expect.poll(() => frame.evaluate(() => window.__sameBoyAudioContext?.resumeCalls)).toBe(1);
  await expect.poll(() => page.evaluate(() => window.__sameBoyAudioEvents.some((event) => event.operation === "audio-resume" && event.operationEvent === "pending")), { timeout: 6_000 }).toBe(true);
  await expect(audioButton).toBeHidden();
  await frame.locator("#screen").dispatchEvent("pointerdown");
  await expect.poll(() => frame.evaluate(() => window.__sameBoyAudioContext?.resumeCalls)).toBe(2);
  await expect.poll(() => page.evaluate(() => window.__sameBoyAudioEvents.filter((event) => event.operation === "audio-resume" && event.operationEvent === "pending").length), { timeout: 6_000 }).toBe(2);
  await expect(audioButton).toBeHidden();
  await frame.evaluate(() => window.__sameBoyAudioContext?.rejectResume(1));
  await expect.poll(() => page.evaluate(() => window.__sameBoyAudioEvents.filter((event) => event.operation === "audio-resume" && event.operationEvent === "failed").length)).toBe(1);
  for (let attempt = 3; attempt <= 5; attempt += 1) {
    await frame.locator("#screen").dispatchEvent("pointerdown");
    await expect.poll(() => frame.evaluate(() => window.__sameBoyAudioContext?.resumeCalls)).toBe(attempt);
    await frame.evaluate((index) => window.__sameBoyAudioContext?.rejectResume(index), attempt - 1);
    await expect.poll(() => page.evaluate(() => window.__sameBoyAudioEvents.filter((event) => event.operation === "audio-resume" && event.operationEvent === "failed").length)).toBe(attempt - 1);
    if (attempt < 5) await expect(audioButton).toBeHidden();
  }
  await expect(frame.getByRole("button", { name: "Enable sound" })).toBeVisible();
  await frame.getByRole("button", { name: "Enable sound" }).click();
  await expect.poll(() => frame.evaluate(() => window.__sameBoyAudioContext?.resumeCalls)).toBe(6);
  await expect(audioButton).toBeHidden();
  await frame.locator("#screen").dispatchEvent("pointerdown");
  await expect.poll(() => frame.evaluate(() => window.__sameBoyAudioContext?.resumeCalls)).toBe(6);
  expect(await frame.evaluate(() => window.__sameBoyAudioContextCreates)).toBe(1);
  await frame.evaluate(() => window.__sameBoyAudioContext?.setState("running"));
  await expect(audioButton).toBeHidden();
  await page.getByTestId("immersive-game-menu-toggle").click();
  const activeDiagnostic = page.getByTestId("sameboy-runtime-diagnostic");
  await activeDiagnostic.locator("summary").click();
  await expect(activeDiagnostic).toContainText("Inicialización del runtime WebAssembly: completed");
  await expect(activeDiagnostic).toContainText("Carga de ROM en el core SameBoy: completed");
  await expect(activeDiagnostic).toContainText("Inicio de ejecución");
  await expect(activeDiagnostic).toContainText("Reanudación de audio: completed");
  expect(await frame.evaluate(() => window.__sameBoyRuntime.runFrame())).toBe(true);
});

test("keeps the mobile emulator error panel scrollable and copyable in portrait and landscape", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (value) => { window.__pixzerCopiedDiagnostics = value; } },
    });
  });
  await page.route("**/api/games/local-controls-fixture/download", async (route) => {
    await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "download-unavailable" }) });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dev-test/emulator-controls?console=gb");
  await page.getByRole("button", { name: "Play", exact: true }).click();

  const panel = page.getByTestId("player-launch-panel");
  const details = page.getByTestId("player-technical-details");
  const copy = page.getByRole("button", { name: "Copy diagnostics" });
  await expect(panel).toHaveAttribute("data-error-panel", "true");
  await expect(details).toBeVisible();
  expect(await details.evaluate((element) => element.open)).toBe(false);
  await expect(copy).toBeVisible();
  await copy.click();
  await expect(page.getByRole("status")).toContainText("Diagnostics copied.");
  const copied = await page.evaluate(() => window.__pixzerCopiedDiagnostics);
  expect(copied).toContain("Phase: error");
  expect(copied).toContain("Technical detail:");

  for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
    await page.setViewportSize(viewport);
    await details.locator("summary").click();
    const metrics = await panel.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      return {
        height: bounds.height,
        viewportHeight: window.visualViewport?.height ?? window.innerHeight,
        clientHeight: element.clientHeight,
        scrollHeight: element.scrollHeight,
        overflowY: getComputedStyle(element).overflowY,
      };
    });
    expect(metrics.height).toBeLessThanOrEqual(metrics.viewportHeight);
    expect(metrics.overflowY).toBe("auto");
    if (viewport.height < viewport.width) expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight);
    await panel.evaluate((element) => { element.scrollTop = element.scrollHeight; });
    const detailsVisible = await details.evaluate((element) => {
      const detailBounds = element.getBoundingClientRect();
      const panelBounds = element.closest("[data-error-panel]")?.getBoundingClientRect();
      return Boolean(panelBounds && element.open && detailBounds.top >= panelBounds.top && detailBounds.bottom <= panelBounds.bottom);
    });
    expect(detailsVisible).toBe(true);
    const selection = await details.locator("p").first().evaluate((element) => getComputedStyle(element).userSelect);
    expect(selection).toBe("text");
    await details.locator("summary").click();
  }
});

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
  await expect(frame?.locator("#audio-test")).toBeHidden();
  await expect(frame?.locator("#audio-element-test")).toBeHidden();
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
  const dpadBounds = await dpad.boundingBox();
  expect(dpadBounds).toBeTruthy();
  await dpad.hover({ position: { x: dpadBounds.width / 2, y: 8 } });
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
  await page.getByRole("dialog").getByRole("button", { name: "Close game menu" }).click();
  expect(await hash()).not.toBe(before);
  expect(downloads).toBe(1);
  expect(errors).toEqual([]);

  await page.getByRole("button", { name: "Open game menu" }).click();
  await page.getByLabel("Game Boy skin").selectOption("modern");
  const skinMenu = page.getByRole("dialog");
  if (await skinMenu.isVisible()) await skinMenu.getByRole("button", { name: "Close game menu" }).click();
  const startControl = page.locator('button[data-control-action="start"]');
  for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }, { width: 768, height: 1024 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(viewport);
    const canvasBounds = await screen.boundingBox();
    expect(canvasBounds).toBeTruthy();
    expect(Math.abs(canvasBounds.width / canvasBounds.height - 10 / 9)).toBeLessThan(0.01);
    for (const control of [dpad, page.locator('button[data-control-action="a"]'), startControl]) {
      const bounds = await control.boundingBox();
      expect(bounds).toBeTruthy();
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.y).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width);
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(viewport.height);
    }
    const closedMenuBounds = await screen.boundingBox();
    await page.getByRole("button", { name: "Open game menu" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    const openMenuBounds = await screen.boundingBox();
    expect(openMenuBounds).toEqual(closedMenuBounds);
    await page.getByRole("dialog").getByRole("button", { name: "Close game menu" }).click();
  }
});

test("touch can hold A with the D-pad, slide into a diagonal, and release at the SameBoy core", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "CDP trusted touch dispatch is Chromium-only.");
  await page.setViewportSize({ width: 1440, height: 1000 });
  const rom = await readFile(path.resolve("artifacts/sameboy-build/game2048/source/2048.gb"));
  await page.route("**/api/games/local-controls-fixture/download", async (route) => {
    await route.fulfill({ status: 200, headers: { "content-type": "application/octet-stream", "content-length": String(rom.byteLength), "cache-control": "no-store" }, body: rom });
  });
  await page.goto("/dev-test/emulator-controls?console=gb");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  const iframe = page.locator('iframe[src$="sameboy-frame.html"]');
  await expect(iframe).toBeVisible();
  await expect.poll(() => page.frames().some((candidate) => /sameboy-frame\.html/.test(candidate.url())), { timeout: 20_000 }).toBe(true);
  const frame = page.frame({ url: /sameboy-frame\.html/ });
  expect(frame).toBeTruthy();
  await frame?.locator("#status").waitFor({ state: "detached", timeout: 30_000 });
  const dpad = page.locator('[data-directional-pad="modern"]');
  const dpadBox = await dpad.boundingBox();
  const aBox = await page.locator('button[data-control-action="a"]').boundingBox();
  expect(dpadBox).toBeTruthy();
  expect(aBox).toBeTruthy();
  if (!dpadBox || !aBox) throw new Error("Touch control bounds are unavailable.");
  const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  for (const box of [dpadBox, aBox]) {
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
  }

  const cdp = await page.context().newCDPSession(page);
  const touch = (id, x, y) => ({ id, x, y, radiusX: 2, radiusY: 2, force: 1 });
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [touch(2, aBox.x + aBox.width / 2, aBox.y + aBox.height / 2)],
  });
  await page.waitForTimeout(150);
  const firstTouchMask = await frame?.evaluate(() => window.__sameBoyRuntime?.getPolledButtons());
  if (firstTouchMask !== 1 << 8) {
    const layout = await page.evaluate(() => {
      const ancestors = [];
      for (let element = document.querySelector('button[data-control-action="a"]'); element && ancestors.length < 8; element = element.parentElement) {
        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        ancestors.push({ tag: element.tagName, className: typeof element.className === "string" ? element.className : "", x: rect.x, width: rect.width, position: style.position, left: style.left, transform: style.transform, zoom: style.zoom });
      }
      return { innerWidth, innerHeight, clientWidth: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth, scrollLeft: scrollX, bodyWidth: document.body.getBoundingClientRect().width, visualScale: visualViewport?.scale, devicePixelRatio, ancestors };
    });
    throw new Error(`A touch did not reach the core: ${JSON.stringify({ firstTouchMask, buttonPressed: await page.locator('button[data-control-action="a"]').getAttribute("data-pressed"), aBox, dpadBox, layout })}`);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect.poll(() => frame?.evaluate(() => window.__sameBoyRuntime?.getPolledButtons())).toBe(0);

  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [
      touch(1, dpadBox.x + dpadBox.width / 2, dpadBox.y + dpadBox.height * 0.08),
      touch(2, aBox.x + aBox.width / 2, aBox.y + aBox.height / 2),
    ],
  });
  await expect.poll(() => frame?.evaluate(() => window.__sameBoyRuntime?.getPolledButtons())).toBe((1 << 4) | (1 << 8));

  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [
      touch(1, dpadBox.x + dpadBox.width * 0.82, dpadBox.y + dpadBox.height * 0.18),
      touch(2, aBox.x + aBox.width / 2, aBox.y + aBox.height / 2),
    ],
  });
  await page.waitForTimeout(150);
  const diagonalMask = await frame?.evaluate(() => window.__sameBoyRuntime?.getPolledButtons());
  const diagonalTilt = await dpad.getAttribute("data-tilt");
  const diagonalExpected = (1 << 4) | (1 << 7) | (1 << 8);
  if (diagonalMask !== diagonalExpected) {
    throw new Error(`Touch drag did not retain the diagonal: ${JSON.stringify({ diagonalMask, diagonalTilt })}`);
  }
  expect(diagonalTilt).toBe("up-right");

  const directions = [
    { tilt: "up", x: 0.5, y: 0.08, mask: 1 << 4 },
    { tilt: "right", x: 0.92, y: 0.5, mask: 1 << 7 },
    { tilt: "right-down", x: 0.82, y: 0.82, mask: (1 << 7) | (1 << 5) },
    { tilt: "down", x: 0.5, y: 0.92, mask: 1 << 5 },
    { tilt: "down-left", x: 0.18, y: 0.82, mask: (1 << 5) | (1 << 6) },
    { tilt: "left", x: 0.08, y: 0.5, mask: 1 << 6 },
    { tilt: "up-left", x: 0.18, y: 0.18, mask: (1 << 4) | (1 << 6) },
  ];
  for (const direction of directions) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [
        touch(1, dpadBox.x + dpadBox.width * direction.x, dpadBox.y + dpadBox.height * direction.y),
        touch(2, aBox.x + aBox.width / 2, aBox.y + aBox.height / 2),
      ],
    });
    await expect.poll(() => frame?.evaluate(() => window.__sameBoyRuntime?.getPolledButtons())).toBe(direction.mask | (1 << 8));
    await expect(dpad).toHaveAttribute("data-tilt", direction.tilt);
  }

  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect.poll(() => frame?.evaluate(() => window.__sameBoyRuntime?.getPolledButtons())).toBe(0);
  await cdp.detach();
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

test("Game Boy menu persists sound and haptics and haptics fire once per virtual hold", async ({ page }) => {
  const rom = await readFile(path.resolve("artifacts/sameboy-build/game2048/source/2048.gb"));
  await page.addInitScript(() => {
    window.__pixzerVibrations = [];
    Object.defineProperty(navigator, "vibrate", {
      configurable: true,
      value: (duration) => { window.__pixzerVibrations.push(duration); return true; },
    });
  });
  await page.route("**/api/games/local-controls-fixture/download", async (route) => {
    await route.fulfill({ status: 200, headers: { "content-type": "application/octet-stream", "content-length": String(rom.byteLength), "cache-control": "no-store" }, body: rom });
  });
  await page.goto("/dev-test/emulator-controls?console=gb");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  const frame = page.frameLocator('iframe[src$="sameboy-frame.html"]');
  await expect(frame.locator("#status")).toBeHidden({ timeout: 30_000 });

  await page.getByRole("button", { name: "Open game menu" }).click();
  const menu = page.getByRole("dialog");
  for (const label of ["Resume game", "Sound: On", "Haptic feedback: On", "Restart game", "Return to library"]) {
    await expect(menu.getByRole("button", { name: label, exact: true })).toBeVisible();
  }
  await menu.getByRole("button", { name: "Sound: On" }).click();
  await expect(menu.getByRole("button", { name: "Sound: Off" })).toBeVisible();
  await menu.getByRole("button", { name: "Haptic feedback: On" }).click();
  await expect(menu.getByRole("button", { name: "Haptic feedback: Off" })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("pixzer-haptic-feedback-v1"))).toBe("false");
  await menu.getByRole("button", { name: "Haptic feedback: Off" }).click();
  await menu.getByRole("button", { name: "Close game menu" }).click();

  const aButton = page.locator('button[data-control-action="a"]');
  await aButton.hover();
  await page.mouse.down();
  await expect.poll(() => page.evaluate(() => window.__pixzerVibrations.length)).toBe(1);
  await page.waitForTimeout(180);
  expect(await page.evaluate(() => window.__pixzerVibrations)).toEqual([12]);
  await page.mouse.up();
  await aButton.hover();
  await page.mouse.down();
  await expect.poll(() => page.evaluate(() => window.__pixzerVibrations.length)).toBe(2);
  await page.mouse.up();
});

test("Return to library saves final state and disposes the isolated SameBoy runtime", async ({ page }) => {
  const rom = await readFile(path.resolve("artifacts/sameboy-build/game2048/source/2048.gb"));
  await page.addInitScript(() => {
    window.__sameBoyShutdownMessages = [];
    addEventListener("message", (event) => {
      if (["save-state", "save-battery", "frame-exit"].includes(event.data?.type)) window.__sameBoyShutdownMessages.push(event.data.type);
    });
  });
  await page.route("**/api/games/local-controls-fixture/download", async (route) => {
    await route.fulfill({ status: 200, headers: { "content-type": "application/octet-stream", "content-length": String(rom.byteLength), "cache-control": "no-store" }, body: rom });
  });
  await page.goto("/dev-test/emulator-controls?console=gb&pixzerSameBoyDiag=1");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect.poll(() => page.frames().some((candidate) => /sameboy-frame\.html/.test(candidate.url())), { timeout: 20_000 }).toBe(true);
  const frame = page.frame({ url: /sameboy-frame\.html/ });
  if (!frame) throw new Error("SameBoy iframe did not attach");
  await frame.locator("#status").waitFor({ state: "detached", timeout: 30_000 });
  await page.getByRole("button", { name: "Open game menu" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Return to library" }).click();
  await expect(page).toHaveURL(/\/library$/);
  expect(await page.evaluate(() => window.__sameBoyShutdownMessages)).toEqual(["save-state", "save-battery", "frame-exit"]);
});
