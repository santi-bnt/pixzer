import { expect, test } from "@playwright/test";

const fixtures = [
  { console: "gb", input: ["Enter", "ArrowRight", "ArrowUp"], audio: false },
  { console: "gbc", input: ["Enter", "Enter", "ArrowRight", "x"], audio: true },
  {
    console: "gba",
    input: ["Enter", "x", "ArrowRight", "ArrowLeft"],
    audio: true,
  },
  {
    console: "nds",
    input: ["Enter", "Enter", "ArrowRight", "x"],
    audio: true,
    touch: true,
  },
  { console: "n64", input: ["Enter", "x", "ArrowRight"], audio: true },
];

async function getPlayerFrame(page) {
  await expect(page.locator("#player")).toBeVisible();
  const frame = page.frame({ url: /player-frame\.html/ });
  expect(frame).toBeTruthy();
  return frame;
}

async function videoSummary(frame, canvas) {
  const screenshot = await canvas.screenshot({ type: "png" });
  return frame.evaluate(async (encodedScreenshot) => {
    try {
      const binary = atob(encodedScreenshot);
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index += 1)
        bytes[index] = binary.charCodeAt(index);
      const bitmap = await createImageBitmap(
        new Blob([bytes], { type: "image/png" }),
      );
      const sample = new OffscreenCanvas(24, 24);
      const context = sample.getContext("2d", { willReadFrequently: true });
      if (!context) return null;
      const width = bitmap.width;
      const height = bitmap.height;
      context.drawImage(bitmap, 0, 0, 24, 24);
      bitmap.close();
      const pixels = context.getImageData(0, 0, 24, 24).data;
      const colors = new Set();
      const sampled = [];
      let visible = 0;
      for (let index = 0; index < pixels.length; index += 4) {
        const [red, green, blue, alpha] = pixels.slice(index, index + 4);
        if (alpha > 0) visible += 1;
        colors.add(`${red >> 4},${green >> 4},${blue >> 4},${alpha >> 4}`);
        sampled.push(`${red >> 4}${green >> 4}${blue >> 4}${alpha >> 4}`);
      }
      return {
        width,
        height,
        colors: colors.size,
        visible,
        signature: sampled.join(""),
      };
    } catch (error) {
      return {
        error:
          error instanceof Error ? error.message : "screenshot decode failed",
      };
    }
  }, screenshot.toString("base64"));
}

for (const fixture of fixtures) {
  test(`${fixture.console.toUpperCase()} boots its pinned core, renders video, accepts input, and restores a save state`, async ({
    page,
  }) => {
    const externalRequests = [];
    const browserDiagnostics = [];
    page.on("console", (message) => {
      if (
        message.type() === "error" &&
        !message.text().includes("screen-wake-lock")
      )
        browserDiagnostics.push(`console: ${message.text()}`);
    });
    page.on("pageerror", (error) => {
      if (!error.message.includes("WakeLock"))
        browserDiagnostics.push(`pageerror: ${error.message}`);
    });
    page.on("requestfailed", (request) =>
      browserDiagnostics.push(
        `requestfailed: ${request.url()} (${request.failure()?.errorText ?? "unknown"})`,
      ),
    );
    await page.addInitScript(() => {
      const audioContexts = [];
      const audioTaps = [];
      Object.defineProperty(window, "__pixzerAudioContexts", {
        value: audioContexts,
      });
      Object.defineProperty(window, "__pixzerAudioTaps", { value: audioTaps });
      const OriginalAudioContext = window.AudioContext;
      if (OriginalAudioContext) {
        window.AudioContext = new Proxy(OriginalAudioContext, {
          construct(target, args, newTarget) {
            const context = Reflect.construct(target, args, newTarget);
            audioContexts.push(context);
            return context;
          },
        });
      }
      const connect = AudioNode.prototype.connect;
      AudioNode.prototype.connect = function (destination, ...args) {
        if (destination === this.context.destination) {
          const analyser = this.context.createAnalyser();
          analyser.fftSize = 256;
          audioTaps.push({ context: this.context, analyser });
          connect.call(this, analyser);
          connect.call(analyser, destination);
          return analyser;
        }
        return connect.call(this, destination, ...args);
      };
    });
    page.on("request", (request) => {
      const origin = new URL(request.url()).origin;
      if (
        origin !== "http://127.0.0.1:3100" &&
        origin !== "http://127.0.0.1:3001"
      )
        externalRequests.push(origin);
    });

    await page.goto(`/?console=${fixture.console}`);
    await page.getByRole("button", { name: "Start fixture" }).click();
    await expect(page.locator("#status")).toHaveAttribute(
      "data-state",
      "ready",
    );
    expect(await page.evaluate(() => window.__playerLaunchCount)).toBe(1);

    const frame = await getPlayerFrame(page);
    const canvas = frame.locator("#game canvas");
    await expect(canvas).toBeVisible();
    await expect
      .poll(async () => (await videoSummary(frame, canvas))?.colors ?? 0, {
        timeout: 20_000,
      })
      .toBeGreaterThan(1);
    const beforeInputVideo = await videoSummary(frame, canvas);

    if (fixture.touch) {
      const bounds = await canvas.boundingBox();
      expect(bounds).toBeTruthy();
      await page.touchscreen.tap(
        bounds.x + bounds.width / 2,
        bounds.y + bounds.height * 0.69,
      );
    } else {
      await canvas.click();
    }
    for (const key of fixture.input) {
      await page.keyboard.press(key);
      await page.waitForTimeout(120);
    }
    await page.waitForTimeout(500);
    const afterInputVideo = await videoSummary(frame, canvas);
    expect
      .soft(
        afterInputVideo?.colors ?? 0,
        "The rendered game frame should contain visible color variation after input",
      )
      .toBeGreaterThan(1);
    expect
      .soft(
        afterInputVideo?.visible ?? 0,
        "The rendered game frame should contain visible pixels",
      )
      .toBeGreaterThan(50);
    expect.soft(afterInputVideo?.width ?? 0).toBeGreaterThan(0);
    expect.soft(afterInputVideo?.height ?? 0).toBeGreaterThan(0);
    expect
      .soft(
        afterInputVideo?.signature,
        "The game frame should change after the console-specific input sequence",
      )
      .not.toBe(beforeInputVideo?.signature);

    const audioState = await frame.evaluate(() => {
      const contexts = window.__pixzerAudioContexts ?? [];
      const taps = window.__pixzerAudioTaps ?? [];
      let peak = 0;
      for (const tap of taps) {
        const values = new Float32Array(tap.analyser.fftSize);
        tap.analyser.getFloatTimeDomainData(values);
        for (const value of values) peak = Math.max(peak, Math.abs(value));
      }
      return {
        contexts: contexts.map((context) => context.state),
        taps: taps.length,
        peak,
      };
    });
    if (fixture.audio) {
      expect
        .soft(audioState.contexts, "Web Audio context should be running")
        .toContain("running");
      expect
        .soft(audioState.taps, "A Web Audio output should be connected")
        .toBeGreaterThan(0);
      expect
        .soft(audioState.peak, "The fixture should produce audible samples")
        .toBeGreaterThan(0.0001);
    }

    await frame.locator(".ejs_virtualGamepad_open").click();
    const menuBar = frame.locator(".ejs_menu_bar");
    await expect(menuBar).not.toHaveClass(/ejs_menu_bar_hidden/);
    await frame.getByRole("button", { name: /save state/i }).click();
    try {
      await expect(page.locator("#status")).toHaveAttribute(
        "data-state",
        "saved",
      );
    } catch {
      throw new Error(
        `Save state did not reach the harness: ${JSON.stringify({
          status: await page.locator("#status").getAttribute("data-state"),
          events: await page.evaluate(() => window.__playerEvents),
          launchCount: await page.evaluate(() => window.__playerLaunchCount),
        })}`,
      );
    }
    expect(await page.evaluate(() => window.__lastSaveLength)).toBeGreaterThan(
      0,
    );

    await page.reload();
    await page.getByRole("button", { name: "Restore saved state" }).click();
    await expect(page.locator("#status")).toHaveAttribute(
      "data-state",
      "ready",
    );
    const restoredFrame = await getPlayerFrame(page);
    const restoredVideo = await videoSummary(
      restoredFrame,
      restoredFrame.locator("#game canvas"),
    );
    expect(restoredVideo?.colors).toBeGreaterThan(1);
    expect(externalRequests).toEqual([]);
  });
}

test("interrupted fixture transfer is surfaced and the player rejects ROMs above its memory cap", async ({
  page,
}) => {
  await page.goto("/?console=gb");
  await page
    .getByRole("button", { name: "Simulate interrupted fixture download" })
    .click();
  await expect(page.locator("#status")).toHaveAttribute("data-state", "error");
  await expect(page.locator("#status")).toContainText("was rejected");

  await page.evaluate(() => window.__launchOversizedFixture());
  await expect(page.locator("#status")).toHaveAttribute("data-state", "error");
  await expect
    .poll(() =>
      page.evaluate(() =>
        window.__playerEvents.some(
          (event) => event.errorCode === "rom-load-failed",
        ),
      ),
    )
    .toBe(true);
});
