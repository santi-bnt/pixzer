import { expect, test } from "@playwright/test";

const testDiagnostics = new WeakMap();

const fixtures = [
  { console: "gb", input: ["Enter", "ArrowRight", "ArrowUp"], audio: false },
  // GBHack: Enter starts from its title screen; Z is the documented action key.
  { console: "gbc", input: ["Enter", "z", "ArrowRight", "z"], audio: true },
  {
    console: "gba",
    // Wait for the startup splash; Enter confirms the highlighted 1 PLAYER menu item.
    input: ["Enter", "x", "ArrowRight", "ArrowLeft"],
    audio: true,
    audioWindowMs: 10_000,
    waitBeforeInputMs: 5_500,
    waitAfterInputMs: 2_000,
  },
  {
    console: "nds",
    // Tap English on the lower screen, then use A (Z in this control scheme)
    // to confirm and Start to advance from the language screen.
    input: ["z", "Enter"],
    audio: true,
    audioWindowMs: 10_000,
    touch: true,
  },
  {
    console: "n64",
    // Pip's Pong opens its highlighted title-menu Start item with Start/Enter.
    input: ["Enter"],
    audio: true,
    audioWindowMs: 10_000,
  },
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
      const sampledCells = [];
      let signature = 2166136261;
      let visible = 0;
      for (let index = 0; index < pixels.length; index += 4) {
        const [red, green, blue, alpha] = pixels.slice(index, index + 4);
        if (alpha > 0) visible += 1;
        colors.add(`${red >> 4},${green >> 4},${blue >> 4},${alpha >> 4}`);
        sampledCells.push(`${red >> 4},${green >> 4},${blue >> 4},${alpha >> 4}`);
        for (const channel of [red, green, blue, alpha]) {
          signature ^= channel;
          signature = Math.imul(signature, 16777619);
        }
      }
      return {
        width,
        height,
        colors: colors.size,
        visible,
        sampledCells,
        signature: (signature >>> 0).toString(16).padStart(8, "0"),
      };
    } catch (error) {
      return {
        error:
          error instanceof Error ? error.message : "screenshot decode failed",
      };
    }
  }, screenshot.toString("base64"));
}

async function sampleAudio(frame, durationMs = 3_000) {
  return frame.evaluate(async (sampleDuration) => {
    const contexts = window.__pixzerAudioContexts ?? [];
    const taps = window.__pixzerAudioTaps ?? [];
    const measurements = [];
    const endAt = performance.now() + sampleDuration;
    while (performance.now() < endAt) {
      let windowPeak = 0;
      let windowRms = 0;
      let sampleCount = 0;
      for (const tap of taps) {
        const values = new Float32Array(tap.analyser.fftSize);
        tap.analyser.getFloatTimeDomainData(values);
        let sumSquares = 0;
        for (const value of values) {
          windowPeak = Math.max(windowPeak, Math.abs(value));
          sumSquares += value * value;
          sampleCount += 1;
        }
        if (values.length > 0)
          windowRms = Math.max(windowRms, Math.sqrt(sumSquares / values.length));
      }
      measurements.push({ peak: windowPeak, rms: windowRms, sampleCount });
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return {
      durationMs: sampleDuration,
      contextStates: contexts.map((context) => context.state),
      stateTransitions: window.__pixzerAudioTransitions ?? [],
      connectedOutputs: taps.length,
      measurementWindows: measurements.length,
      audibleWindows: measurements.filter((entry) => entry.peak > 0.0001).length,
      maximumPeak: Math.max(0, ...measurements.map((entry) => entry.peak)),
      maximumRms: Math.max(0, ...measurements.map((entry) => entry.rms)),
      sampledValues: measurements.reduce((total, entry) => total + entry.sampleCount, 0),
    };
  }, durationMs);
}

test.afterEach(async ({ page }, testInfo) => {
  if (testInfo.status === testInfo.expectedStatus) return;
  const frames = await Promise.all(page.frames().map(async (frame) => {
    try {
      return await frame.evaluate(() => {
        const canvas = document.querySelector("#game canvas");
        const manager = window.EJS_emulator?.gameManager;
        let stateProbe = null;
        if (manager) {
          try {
            const supported = manager.supportsStates();
            if (supported) {
              const description = manager.functions.saveStateInfo();
              stateProbe = { supported, snapshotBytes: Number(description.split("|")[0]) };
            } else stateProbe = { supported };
          } catch {
            stateProbe = { supported: true, probe: "failed" };
          }
        }
        const coreOptions = manager?.functions?.getCoreOptions?.() ?? "";
        const getCurrentOption = (name) => {
          const line = coreOptions.split("\n").find((entry) => entry.startsWith(`${name}|`));
          return line?.split("|")[1] ?? null;
        };
        const taps = window.__pixzerAudioTaps ?? [];
        let peak = 0;
        for (const tap of taps) {
          const values = new Float32Array(tap.analyser.fftSize);
          tap.analyser.getFloatTimeDomainData(values);
          for (const value of values) peak = Math.max(peak, Math.abs(value));
        }
        return {
          core: manager?.EJS?.getCore?.() ?? null,
          focus: document.hasFocus(),
          activeElement: document.activeElement?.tagName ?? null,
          canvas: canvas ? { width: canvas.width, height: canvas.height } : null,
          contextStates: (window.__pixzerAudioContexts ?? []).map((context) => context.state),
          connectedOutputs: taps.length,
          currentPeak: peak,
          stateProbe,
          pointerEvents: window.__pixzerPointerEvents ?? [],
          simulatedInputs: window.__pixzerSimulatedInputs ?? [],
          controlMap: window.EJS_emulator?.controls?.[0] ?? {},
          pointerSettings: manager?.EJS?.getCore?.() === "desmume2015"
            ? {
                pointerType: getCurrentOption("desmume_pointer_type"),
                pointerEnabled: getCurrentOption("desmume_pointer_mouse"),
              }
            : null,
        };
      });
    } catch {
      return { frame: "unavailable" };
    }
  }));
  await testInfo.attach("emulator-diagnostics.json", {
    body: JSON.stringify({
      ...(testDiagnostics.get(page) ?? {}),
      harness: await page.evaluate(() => ({
        status: document.querySelector("#status")?.getAttribute("data-state") ?? null,
        playerEvents: window.__playerEvents ?? [],
        saveBytes: window.__lastSaveLength ?? null,
      })).catch(() => null),
      frames,
    }, null, 2),
    contentType: "application/json",
  });
  console.log("Emulator failure summary", JSON.stringify({
    fixture: testDiagnostics.get(page)?.fixture,
    video: {
      before: testDiagnostics.get(page)?.video?.before && {
        width: testDiagnostics.get(page).video.before.width,
        height: testDiagnostics.get(page).video.before.height,
        colors: testDiagnostics.get(page).video.before.colors,
        visible: testDiagnostics.get(page).video.before.visible,
      },
      after: testDiagnostics.get(page)?.video?.after && {
        width: testDiagnostics.get(page).video.after.width,
        height: testDiagnostics.get(page).video.after.height,
        colors: testDiagnostics.get(page).video.after.colors,
        visible: testDiagnostics.get(page).video.after.visible,
      },
      changedSampleCells: testDiagnostics.get(page)?.video?.changedSampleCells ?? null,
    },
    audio: testDiagnostics.get(page)?.audio,
    input: testDiagnostics.get(page)?.input,
    saveBytes: testDiagnostics.get(page)?.saveBytes ?? null,
    harness: await page.evaluate(() => ({ status: document.querySelector("#status")?.getAttribute("data-state"), saveBytes: window.__lastSaveLength })).catch(() => null),
    frames,
  }));
});

for (const fixture of fixtures) {
  test(`${fixture.console.toUpperCase()} boots its pinned core, renders video, accepts input, and restores a save state`, async ({
    page,
  }, testInfo) => {
    const externalRequests = [];
    const browserDiagnostics = [];
    const diagnosticData = { fixture: fixture.console, externalRequests, browserDiagnostics, video: {}, audio: null };
    testDiagnostics.set(page, diagnosticData);
    const redact = (value) =>
      String(value)
        .replace(/https?:\/\/[^\s)]+/g, (raw) => {
          try {
            const url = new URL(raw);
            return `${url.origin}${url.pathname}`;
          } catch {
            return "<url>";
          }
        })
        .replace(/([?&](?:token|code|key|secret|auth|state)=)[^&\s]+/gi, "$1<redacted>")
        .slice(0, 400);
    page.on("console", (message) => {
      if (
        message.type() === "error" &&
        !message.text().includes("screen-wake-lock")
      )
        browserDiagnostics.push(`console: ${redact(message.text())}`);
    });
    page.on("pageerror", (error) => {
      if (!error.message.includes("WakeLock"))
        browserDiagnostics.push(`pageerror: ${redact(error.message)}`);
    });
    page.on("requestfailed", (request) =>
      browserDiagnostics.push(
        `requestfailed: ${new URL(request.url()).origin}${new URL(request.url()).pathname} (${request.failure()?.errorText ?? "unknown"})`,
      ),
    );
    await page.addInitScript(() => {
      const audioContexts = [];
      const audioTaps = [];
      const audioTransitions = [];
      Object.defineProperty(window, "__pixzerAudioContexts", {
        value: audioContexts,
      });
      Object.defineProperty(window, "__pixzerAudioTaps", { value: audioTaps });
      Object.defineProperty(window, "__pixzerAudioTransitions", { value: audioTransitions });
      const OriginalAudioContext = window.AudioContext;
      if (OriginalAudioContext) {
        window.AudioContext = new Proxy(OriginalAudioContext, {
          construct(target, args, newTarget) {
            const context = Reflect.construct(target, args, newTarget);
            audioContexts.push(context);
            audioTransitions.push({ state: context.state, elapsedMs: 0 });
            context.addEventListener("statechange", () =>
              audioTransitions.push({
                state: context.state,
                elapsedMs: Math.round(context.currentTime * 1000),
              }),
            );
            return context;
          },
        });
      }
      const connect = AudioNode.prototype.connect;
      AudioNode.prototype.connect = function (destination, ...args) {
        if (destination === this.context.destination) {
          const analyser = this.context.createAnalyser();
          analyser.fftSize = 1024;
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
    diagnosticData.video.before = beforeInputVideo;
    await frame.evaluate(() => {
      const manager = window.EJS_emulator?.gameManager;
      if (!manager) return;
      window.__pixzerSimulatedInputs = [];
      const original = manager.simulateInput.bind(manager);
      manager.simulateInput = (...args) => {
        window.__pixzerSimulatedInputs.push(args);
        return original(...args);
      };
      window.__pixzerPointerEvents = [];
      for (const eventName of ["pointerdown", "mousedown", "touchstart", "pointerup", "mouseup", "touchend"]) {
        document.querySelector("canvas")?.addEventListener(eventName, (event) => {
          window.__pixzerPointerEvents.push({
            type: eventName,
            x: "clientX" in event ? Math.round(event.clientX) : null,
            y: "clientY" in event ? Math.round(event.clientY) : null,
          });
        }, true);
      }
    });

    if (fixture.touch) {
      const bounds = await canvas.boundingBox();
      expect(bounds).toBeTruthy();
      await page.touchscreen.tap(
        bounds.x + bounds.width / 2,
        bounds.y + bounds.height * 0.667,
      );
      await page.waitForTimeout(500);
      await canvas.screenshot({ path: testInfo.outputPath("nds-after-language-touch.png") });
    } else {
      await canvas.click();
    }
    if (fixture.waitBeforeInputMs)
      await page.waitForTimeout(fixture.waitBeforeInputMs);
    for (const key of fixture.input) {
      await page.keyboard.press(key);
      await page.waitForTimeout(120);
    }
    if (fixture.waitAfterInputMs)
      await page.waitForTimeout(fixture.waitAfterInputMs);
    await page.waitForTimeout(500);
    await page.waitForTimeout(1_000);
    const afterInputVideo = await videoSummary(frame, canvas);
    diagnosticData.video.after = afterInputVideo;
    const changedSampleCells = beforeInputVideo?.sampledCells && afterInputVideo?.sampledCells
      ? beforeInputVideo.sampledCells.reduce(
          (count, cell, index) => count + Number(cell !== afterInputVideo.sampledCells[index]),
          0,
        )
      : 0;
    diagnosticData.video.changedSampleCells = changedSampleCells;
    diagnosticData.input = await frame.evaluate(() => ({
      focus: document.hasFocus(),
      activeElement: document.activeElement?.tagName ?? null,
      simulatedInputs: window.__pixzerSimulatedInputs ?? [],
      pointerEvents: window.__pixzerPointerEvents ?? [],
    }));
    if (fixture.console === "gba" || fixture.console === "nds" || fixture.console === "n64") {
      await canvas.screenshot({ path: testInfo.outputPath(`${fixture.console}-after-input.png`) });
    }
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
    if (fixture.console === "nds") {
      // The Pong DS fixture begins on a language-selection screen. Require a
      // material, stable-looking frame transition, not just a running core or
      // a few animated pixels, before treating touchscreen/menu input as working.
      expect
        .soft(changedSampleCells, "DS menu input must change a meaningful portion of the rendered screens")
        .toBeGreaterThan(30);
    }

    const audioState = fixture.audio
      ? await sampleAudio(frame, fixture.audioWindowMs ?? 3_000)
      : null;
    diagnosticData.audio = audioState;
    if (fixture.console === "gba" || fixture.console === "n64")
      await canvas.screenshot({ path: testInfo.outputPath(`${fixture.console}-after-audio-window.png`) });
    if (audioState) {
      await testInfo.attach(`${fixture.console}-audio-measurement.json`, {
        body: JSON.stringify(audioState, null, 2),
        contentType: "application/json",
      });
    }
  if (fixture.audio) {
      expect
        .soft(audioState.contextStates, "Web Audio context should be running; suspended means autoplay remained blocked after input")
        .toContain("running");
      expect
        .soft(audioState.connectedOutputs, "A Web Audio output should be connected")
        .toBeGreaterThan(0);
      expect
        .soft(audioState.audibleWindows, `Fixture should produce samples during the ${audioState.durationMs / 1000}-second gameplay window; a running context + connected output distinguishes autoplay from silent core/fixture`)
        .toBeGreaterThan(0);
      expect
        .soft(audioState.maximumPeak, "Maximum observed audio peak across the full measurement window")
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
    diagnosticData.saveBytes = await page.evaluate(() => window.__lastSaveLength);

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
