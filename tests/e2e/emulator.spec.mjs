import { expect, test } from "@playwright/test";

const testDiagnostics = new WeakMap();

const fixtures = [
  { console: "gb", input: ["Enter", "ArrowRight", "ArrowUp"], audio: false },
  // GBHack: Enter starts from its title screen; Z is the documented action key.
  { console: "gbc", input: ["Enter", "z", "ArrowRight", "z"], audio: true },
  {
    console: "gba",
    // @rkanoid waits 600 VBlanks before its title/menu. Enter is START and
    // selects one player; hold A (Z) while positioning, then release A to serve.
    input: ["Enter", "z", "ArrowRight", "ArrowLeft", "z"],
    inputDelayMs: 700,
    audio: false,
    waitBeforeInputMs: 12_000,
    waitAfterInputMs: 2_000,
  },
  {
    console: "gba",
    testName: "GBA audio samples are measured independently during gameplay",
    input: ["Enter", "z", "ArrowRight", "ArrowLeft", "z"],
    inputDelayMs: 700,
    audio: true,
    audioOnly: true,
    audioWindowMs: 10_000,
    waitBeforeInputMs: 12_000,
    waitAfterInputMs: 2_000,
  },
  {
    console: "nds",
    // Pong DS requires two lower-screen taps: English, then 1 player.
    // Arrow keys move the gameplay paddle after the second screen transition.
    input: ["ArrowUp", "ArrowDown"],
    audio: true,
    audioWindowMs: 10_000,
    touch: true,
  },
  {
    console: "n64",
    // Pip's Pong listens on physical ports 2/3, which EmulatorJS exposes as
    // zero-based player indexes 1/2. The E2E parent routes this fixture only
    // to those indexes; other console fixtures remain on player 0.
    input: ["t", "g", "Enter", "x"],
    inputDelayMs: 700,
    audio: true,
    // Pip's Pong references describe controls/gameplay but don't establish
    // that this build emits audio. Measure it; don't infer an audio defect.
    audioExpected: false,
    audioWindowMs: 10_000,
  },
];

async function getPlayerFrame(page) {
  await expect(page.locator("#player")).toBeVisible();
  const frame = page.frame({ url: /player-frame\.html/ });
  expect(frame).toBeTruthy();
  return frame;
}

async function pressEmulatedKey(page, key, holdMs = 180) {
  await page.keyboard.down(key);
  await page.waitForTimeout(holdMs);
  await page.keyboard.up(key);
  // Allow the emulated core to consume the released state on a following frame.
  await page.waitForTimeout(80);
}

async function tapDsScreen(cdp, x, y) {
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x, y, id: 1, radiusX: 2, radiusY: 2, force: 1 }],
  });
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [{ x, y, id: 1, radiusX: 2, radiusY: 2, force: 1 }],
  });
  await new Promise((resolve) => setTimeout(resolve, 180));
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await new Promise((resolve) => setTimeout(resolve, 400));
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

async function n64GameplayRegions(frame, canvas) {
  const screenshot = await canvas.screenshot({ type: "png" });
  return frame.evaluate(async (encodedScreenshot) => {
    const binary = atob(encodedScreenshot);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1)
      bytes[index] = binary.charCodeAt(index);
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const sample = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = sample.getContext("2d", { willReadFrequently: true });
    if (!context) return null;
    context.drawImage(bitmap, 0, 0);
    const regions = {
      leftScore: { x: 0.12, y: 0.07, width: 0.2, height: 0.08 },
      rightScore: { x: 0.66, y: 0.07, width: 0.2, height: 0.08 },
      leftPaddle: { x: 0.14, y: 0.39, width: 0.055, height: 0.2 },
      rightPaddle: { x: 0.8, y: 0.39, width: 0.055, height: 0.2 },
      // The ball is animated and may be anywhere in the open court by the
      // time a screenshot is sampled. Exclude the score and paddle columns;
      // this court region should contain only the moving ball in Pip's Pong.
      ball: { x: 0.22, y: 0.2, width: 0.56, height: 0.65 },
    };
    const result = {};
    for (const [name, region] of Object.entries(regions)) {
      const x = Math.round(region.x * bitmap.width);
      const y = Math.round(region.y * bitmap.height);
      const width = Math.round(region.width * bitmap.width);
      const height = Math.round(region.height * bitmap.height);
      const pixels = context.getImageData(x, y, width, height).data;
      let brightPixels = 0;
      for (let index = 0; index < pixels.length; index += 4) {
        if (pixels[index] + pixels[index + 1] + pixels[index + 2] > 45)
          brightPixels += 1;
      }
      result[name] = { brightPixels, signature: pixels.reduce((hash, value) => Math.imul(hash ^ value, 16777619) >>> 0, 2166136261).toString(16) };
    }
    bitmap.close();
    return result;
  }, screenshot.toString("base64"));
}

async function ndsLeftPaddle(frame, canvas) {
  const screenshot = await canvas.screenshot({ type: "png" });
  return frame.evaluate(async (encodedScreenshot) => {
    const bytes = Uint8Array.from(atob(encodedScreenshot), (value) => value.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const context = new OffscreenCanvas(bitmap.width, bitmap.height)
      .getContext("2d", { willReadFrequently: true });
    if (!context) return null;
    context.drawImage(bitmap, 0, 0);
    // Pong DS's player paddle is at x=8 in the upper 256x192 display.
    // The stacked 256x384 image is contained in the 900x700 test canvas.
    const renderedScale = Math.min(bitmap.width / 256, bitmap.height / 384);
    const left = Math.round((bitmap.width - 256 * renderedScale) / 2 + 5 * renderedScale);
    const top = Math.round(45 * renderedScale);
    const width = Math.max(1, Math.round(14 * renderedScale));
    const height = Math.max(1, Math.round(100 * renderedScale));
    const pixels = context.getImageData(left, top, width, height).data;
    let count = 0;
    let weightedY = 0;
    for (let y = 0; y < height; y += 1) {
      let rowCount = 0;
      for (let x = 0; x < width; x += 1) {
        const offset = (y * width + x) * 4;
        if (pixels[offset] > 235 && pixels[offset + 1] > 235 && pixels[offset + 2] > 235)
          rowCount += 1;
      }
      if (rowCount > 0) {
        count += rowCount;
        weightedY += rowCount * (top + y);
      }
    }
    bitmap.close();
    return count > 0 ? { brightPixels: count, centroidY: weightedY / count } : { brightPixels: 0, centroidY: null };
  }, screenshot.toString("base64"));
}

async function sampleAudio(frame, durationMs = 3_000) {
  return frame.evaluate(async (sampleDuration) => {
    const contexts = window.__pixzerAudioContexts ?? [];
    const taps = window.__pixzerAudioTaps ?? [];
    const manager = window.EJS_emulator?.gameManager;
    const audioLibrary = manager?.Module?.AL ?? window.Module?.AL ?? null;
    const audioCoreContext = audioLibrary?.currentCtx ?? null;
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
      sourceNodes: taps.map((tap) => tap.sourceNode),
      audioRuntime: {
        core: manager?.EJS?.getCore?.() ?? null,
        libraryPresent: Boolean(audioLibrary),
        currentContextPresent: Boolean(audioCoreContext),
        sampleRate: audioCoreContext?.audioCtx?.sampleRate ?? null,
        contextState: audioCoreContext?.audioCtx?.state ?? null,
        sourceCount: audioCoreContext?.sources?.length ?? null,
        sourceGains: (audioCoreContext?.sources ?? []).map((source) => ({
          nodeType: source.gain?.constructor?.name ?? null,
          value: source.gain?.gain?.value ?? null,
        })),
      },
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
        const alContext = manager?.Module?.AL?.currentCtx;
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
          audioLibrary: alContext ? {
            state: alContext.audioCtx?.state ?? null,
            sourceCount: alContext.sources?.length ?? null,
            sources: (alContext.sources ?? []).map((source) => ({
              gainNode: source.gain?.constructor?.name ?? null,
              gainValue: source.gain?.gain?.value ?? null,
            })),
            tappedNodes: taps.map((tap) => tap.sourceNode),
          } : null,
          currentPeak: peak,
          stateProbe,
          pointerEvents: window.__pixzerPointerEvents ?? [],
          simulatedInputs: window.__pixzerSimulatedInputs ?? [],
          pointerOptions: manager?.EJS?.allSettings
            ? {
                enabled: manager.EJS.allSettings.desmume_pointer_mouse ?? null,
                type: manager.EJS.allSettings.desmume_pointer_type ?? null,
              }
            : null,
          configuredPointerDefaults:
            manager?.EJS?.config?.defaultOptions ?? null,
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
  const testName = fixture.testName ?? `${fixture.console.toUpperCase()} boots its pinned core, renders video, accepts input, and restores a save state`;
  test(testName, async ({
    page,
  }, testInfo) => {
    const externalRequests = [];
    const browserDiagnostics = [];
    const diagnosticData = { fixture: fixture.console, externalRequests, browserDiagnostics, video: {}, audio: null, input: {} };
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
          audioTaps.push({
            context: this.context,
            analyser,
            sourceNode: this.constructor?.name ?? "unknown",
          });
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
        origin !== "http://127.0.0.1:3101"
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
    const playerEvents = await page.evaluate(() => window.__playerEvents);
    expect(playerEvents.some((event) => event.type === "frame-ready"))
      .toBe(true);
    expect(playerEvents.some((event) => event.code === "core-registry-validated"))
      .toBe(true);
    expect(playerEvents.some((event) => event.code === "rom-blob-accepted" && event.bytes > 0))
      .toBe(true);
    expect(playerEvents.some((event) => event.code === "core-runtime-ready"))
      .toBe(true);

    const frame = await getPlayerFrame(page);
    const canvas = frame.locator("#game canvas");
    await expect(canvas).toBeVisible();
    // A real user gesture focuses the EJS canvas and unlocks browser audio.
    // Make it before the first video sample so autoplay policy is not mistaken
    // for a rendering/core failure.
    if (!fixture.touch) await canvas.click();
    await expect
      .poll(async () => (await videoSummary(frame, canvas))?.colors ?? 0, {
        timeout: 20_000,
      })
      .toBeGreaterThan(1);
    if (fixture.console === "gb") {
      const originalViewport = page.viewportSize();
      for (const width of [1440, 390, 375, 320]) {
        const height = width < 600 ? 844 : 960;
        await page.setViewportSize({ width, height });
        await expect.poll(() => frame.evaluate(() => {
          const canvas = document.querySelector("#game canvas");
          if (!canvas) return null;
          const rect = canvas.getBoundingClientRect();
          const style = getComputedStyle(canvas);
          return {
            cssRatio: rect.width / rect.height,
            pixelRatio: canvas.width / canvas.height,
            imageRendering: style.imageRendering,
            objectFit: style.objectFit,
          };
        })).toMatchObject({ imageRendering: "pixelated", objectFit: "contain" });
        const visual = await frame.evaluate(() => {
          const canvas = document.querySelector("#game canvas");
          const rect = canvas.getBoundingClientRect();
          return { width: rect.width, height: rect.height, ratio: rect.width / rect.height };
        });
        expect(Math.abs(visual.ratio - 160 / 144), `GB canvas must preserve 160:144 at ${width}px`).toBeLessThan(0.02);
        expect(visual.width).toBeLessThanOrEqual(width);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `No horizontal overflow at ${width}px`).toBe(true);
        await page.screenshot({ path: testInfo.outputPath(`gb-responsive-${width}.png`), fullPage: true });
      }
      if (originalViewport) await page.setViewportSize(originalViewport);
    }
    const beforeInputVideo = await videoSummary(frame, canvas);
    diagnosticData.video.before = beforeInputVideo;
    const gbInputStages = [];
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
            target: event.target?.tagName ?? null,
            pointerType: "pointerType" in event ? event.pointerType : null,
            buttons: "buttons" in event ? event.buttons : null,
            pressure: "pressure" in event ? event.pressure : null,
            trusted: event.isTrusted,
          });
        }, true);
      }
    });

    let ndsGameplayConfirmed = false;
    if (fixture.touch) {
      const iframeBounds = await page.locator("#player").boundingBox();
      expect(iframeBounds).toBeTruthy();
      const canvasGeometry = await frame.evaluate(() => {
        const element = document.querySelector("#game canvas");
        if (!element) return null;
        const rect = element.getBoundingClientRect();
        return {
          x: rect.x, y: rect.y, width: rect.width, height: rect.height,
          viewportWidth: window.innerWidth, viewportHeight: window.innerHeight,
        };
      });
      expect(canvasGeometry).toBeTruthy();
      // The fixture's source places the English/one-player hitbox at x=52..211,
      // y=53..73 in the lower 256x192 screen. DeSmuME renders the 256x384
      // stacked screens contained in the wider canvas, so account for the
      // horizontal letterbox before mapping source pixels to CSS coordinates.
      const dsScale = Math.min(canvasGeometry.width / 256, canvasGeometry.height / 384);
      const dsRenderedWidth = 256 * dsScale;
      const dsRenderedHeight = 384 * dsScale;
      const localX = canvasGeometry.x + (canvasGeometry.width - dsRenderedWidth) / 2 + dsScale * 131.5;
      const localY = canvasGeometry.y + (canvasGeometry.height - dsRenderedHeight) / 2 + dsScale * (192 + 70);
      const dsTouchX = iframeBounds.x + localX * iframeBounds.width / canvasGeometry.viewportWidth;
      let dsTouchY = iframeBounds.y + localY * iframeBounds.height / canvasGeometry.viewportHeight;
      const pageScrollBeforeTouch = await page.evaluate(() => window.scrollY);
      await page.evaluate((targetY) => {
        const visibleBottom = window.innerHeight - 24;
        if (targetY > visibleBottom) window.scrollBy(0, targetY - visibleBottom);
      }, dsTouchY);
      const pageScrollAfterTouch = await page.evaluate(() => window.scrollY);
      dsTouchY -= pageScrollAfterTouch - pageScrollBeforeTouch;
      diagnosticData.input.pointerGeometry = await canvas.evaluate((element, point) => {
        const rect = element.getBoundingClientRect();
        return {
          css: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
          bitmap: { width: element.width, height: element.height },
          dsButtonPixels: { x: 131.5, y: 70 },
          cssTarget: point,
          hitTarget: document.elementFromPoint(point.localX, point.localY)?.tagName ?? null,
        };
      }, { x: dsTouchX, y: dsTouchY, localX, localY });
      diagnosticData.input.topLevelGeometry = await page.evaluate(({ x, y }) => {
        const frame = document.querySelector("#player");
        const rect = frame?.getBoundingClientRect();
        return {
          viewport: { width: innerWidth, height: innerHeight, scrollX, scrollY },
          iframe: rect ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : null,
          targetElement: document.elementFromPoint(x, y)?.tagName ?? null,
        };
      }, { x: dsTouchX, y: dsTouchY });
      const cdp = await page.context().newCDPSession(page);
      await tapDsScreen(cdp, dsTouchX, dsTouchY);
      const afterTouch = await videoSummary(frame, canvas);
      diagnosticData.input.stages = [{ action: "trusted-touch-English", signature: afterTouch?.signature }];
      await canvas.screenshot({ path: testInfo.outputPath("nds-after-language-touch.png") });
      expect
        (afterTouch?.signature, "The first DS stylus tap must select English and leave the language menu")
        .not.toBe(beforeInputVideo?.signature);
      await tapDsScreen(cdp, dsTouchX, dsTouchY);
      await cdp.detach();
      const afterStartTouch = await videoSummary(frame, canvas);
      diagnosticData.input.stages.push({ action: "trusted-touch-one-player", signature: afterStartTouch?.signature });
      await canvas.screenshot({ path: testInfo.outputPath("nds-after-one-player-touch.png") });
      expect(afterStartTouch?.signature, "The second DS stylus tap must enter the one-player game scene")
        .not.toBe(afterTouch?.signature);
      ndsGameplayConfirmed = true;
    }
    if (fixture.waitBeforeInputMs)
      await page.waitForTimeout(fixture.waitBeforeInputMs);
    const ndsPaddlePositions = [];
    if (fixture.console === "nds")
      ndsPaddlePositions.push(await ndsLeftPaddle(frame, canvas));
    for (const key of fixture.input) {
      await pressEmulatedKey(page, key, fixture.inputDelayMs ?? 180);
      if (fixture.console === "gb") {
        const stage = await videoSummary(frame, canvas);
        gbInputStages.push({ key, signature: stage?.signature, colors: stage?.colors });
      }
      if (fixture.console === "gba" || fixture.console === "nds" || fixture.console === "n64") {
        const stage = await videoSummary(frame, canvas);
        diagnosticData.input.stages ??= [];
        diagnosticData.input.stages.push({ action: `key:${key}`, signature: stage?.signature });
      }
      if (fixture.console === "nds") ndsPaddlePositions.push(await ndsLeftPaddle(frame, canvas));
    }
    if (fixture.console === "nds") {
      diagnosticData.input.paddlePositions = ndsPaddlePositions;
      expect(ndsPaddlePositions[0]?.brightPixels, "Pong DS gameplay must render the player's paddle").toBeGreaterThan(10);
      expect(ndsPaddlePositions[1]?.centroidY, "DS Up must move the player's paddle up").toBeLessThan(ndsPaddlePositions[0]?.centroidY);
      expect(ndsPaddlePositions[2]?.centroidY, "DS Down must move the player's paddle back down").toBeGreaterThan(ndsPaddlePositions[1]?.centroidY);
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
    diagnosticData.input = { ...diagnosticData.input, ...await frame.evaluate(() => ({
      focus: document.hasFocus(),
      activeElement: document.activeElement?.tagName ?? null,
      simulatedInputs: window.__pixzerSimulatedInputs ?? [],
      pointerEvents: window.__pixzerPointerEvents ?? [],
    })) };
    if (fixture.console === "gb") {
      expect(
        diagnosticData.input.simulatedInputs.length,
        "Held keyboard input must reach the Game Boy core through EmulatorJS",
      ).toBeGreaterThan(0);
      await page.evaluate(() => window.__sendVirtualInput(8, 1));
      await expect.poll(() => frame.evaluate(() => window.__pixzerSimulatedInputs ?? [])
        .then((calls) => calls.some(([player, index, value]) => player === 0 && index === 8 && value === 1))).toBe(true);
      await page.evaluate(() => window.__sendVirtualInput(8, 0));
      const observedInputIndexes = new Set(diagnosticData.input.simulatedInputs
        .filter(([, , value]) => value === 1)
        .map(([, index]) => index));
      expect(observedInputIndexes.has(3), "Enter must map to Game Boy Start").toBe(true);
      expect(observedInputIndexes.has(7), "ArrowRight must map to Game Boy right").toBe(true);
      expect(observedInputIndexes.has(4), "ArrowUp must map to Game Boy up").toBe(true);
      expect(gbInputStages).toHaveLength(3);
      expect(gbInputStages[1].signature, "Right must change the visible 2048 game state after Start").not.toBe(gbInputStages[0].signature);
      expect(gbInputStages[2].signature, "Up must change the visible 2048 game state after Right").not.toBe(gbInputStages[1].signature);
      await canvas.screenshot({ path: testInfo.outputPath("gb-2048-after-start-right-up.png") });
      await testInfo.attach("gb-keyboard-input.json", {
        body: JSON.stringify({
          focus: diagnosticData.input.focus,
          activeElement: diagnosticData.input.activeElement,
          simulatedInputs: diagnosticData.input.simulatedInputs,
          gameFramesAfterEachKey: gbInputStages,
          beforeInput: beforeInputVideo?.signature,
          afterInput: afterInputVideo?.signature,
        }, null, 2),
        contentType: "application/json",
      });
    }
    if (fixture.console === "gba" || fixture.console === "nds" || fixture.console === "n64") {
      await canvas.screenshot({ path: testInfo.outputPath(`${fixture.console}-after-input.png`) });
    }
    if (fixture.console === "n64") {
      const regions = await n64GameplayRegions(frame, canvas);
      diagnosticData.video.n64GameplayRegions = regions;
      const buttonInputs = diagnosticData.input.simulatedInputs;
      expect(buttonInputs.some(([player, index, value]) =>
        player === 1 && index === 1 && value === 1),
      "Pip's Pong B must reach physical port 2 (player index 1)").toBe(true);
      expect(buttonInputs.some(([player, index, value]) =>
        player === 2 && index === 1 && value === 1),
      "Pip's Pong B must also reach physical port 3 (player index 2)").toBe(true);
      await testInfo.attach("n64-gameplay-region-probe.json", {
        body: JSON.stringify({
          inputSequence: fixture.input,
          observedInputs: diagnosticData.input.simulatedInputs,
          regionPixels: regions,
        }, null, 2),
        contentType: "application/json",
      });
      expect(regions?.leftScore.brightPixels, "Pip's Pong gameplay must display the left score label").toBeGreaterThan(10);
      expect(regions?.rightScore.brightPixels, "Pip's Pong gameplay must display the right score label").toBeGreaterThan(10);
      expect(regions?.leftPaddle.brightPixels, "Pip's Pong gameplay must display the left paddle").toBeGreaterThan(10);
      expect(regions?.rightPaddle.brightPixels, "Pip's Pong gameplay must display the right paddle").toBeGreaterThan(10);
      expect(regions?.ball.brightPixels, "Pip's Pong gameplay must display the ball").toBeGreaterThan(1);
      const beforeAnalog = regions;
      await pressEmulatedKey(page, "t", 700);
      const afterAnalogUp = await n64GameplayRegions(frame, canvas);
      await pressEmulatedKey(page, "g", 700);
      const afterAnalogDown = await n64GameplayRegions(frame, canvas);
      diagnosticData.video.n64Analog = { before: beforeAnalog, up: afterAnalogUp, down: afterAnalogDown };
      const paddleSignatures = (value) => [value?.leftPaddle?.signature, value?.rightPaddle?.signature].join(":");
      expect(paddleSignatures(afterAnalogUp), "N64 analog-up must visibly move a gameplay paddle")
        .not.toBe(paddleSignatures(beforeAnalog));
      expect(paddleSignatures(afterAnalogDown), "N64 analog-down must visibly change the paddle position")
        .not.toBe(paddleSignatures(afterAnalogUp));
      await testInfo.attach("n64-gameplay-scene.json", { body: JSON.stringify(regions, null, 2), contentType: "application/json" });
      await testInfo.attach("n64-control-responses.json", { body: JSON.stringify(diagnosticData.video.n64Analog, null, 2), contentType: "application/json" });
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

    const audioState = fixture.audio && (fixture.console !== "nds" || ndsGameplayConfirmed)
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
      if (fixture.console === "n64")
        expect(audioState.measurementWindows, "N64 audio observation must sample the full measurement interval")
          .toBeGreaterThan(100);
    }
  if (fixture.audio) {
      expect
        .soft(audioState.contextStates, "Web Audio context should be running; suspended means autoplay remained blocked after input")
        .toContain("running");
      expect
        .soft(audioState.connectedOutputs, "A Web Audio output should be connected")
        .toBeGreaterThan(0);
      if (fixture.audioExpected !== false) {
        expect
          .soft(audioState.audibleWindows, `Fixture should produce samples during the ${audioState.durationMs / 1000}-second gameplay window; a running context + connected output distinguishes autoplay from silent core/fixture`)
          .toBeGreaterThan(0);
        expect
          .soft(audioState.maximumPeak, "Maximum observed audio peak across the full measurement window")
          .toBeGreaterThan(0.0001);
      }
    }
    if (fixture.audioOnly) return;

    await page.evaluate(() => window.__sendPlayerCommand("save"));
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
    if (fixture.console === "gb") {
      expect(
        restoredVideo?.signature,
        "Game Boy save-state restore should reproduce the saved gameplay frame",
      ).toBe(afterInputVideo?.signature);
      await testInfo.attach("gb-save-restore-proof.json", {
        body: JSON.stringify({
          savedFrame: afterInputVideo?.signature,
          restoredFrame: restoredVideo?.signature,
          saveBytes: diagnosticData.saveBytes,
          persistedAcrossReload: true,
        }, null, 2),
        contentType: "application/json",
      });
    }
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
