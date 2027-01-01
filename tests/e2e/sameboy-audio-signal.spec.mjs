import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";

function createToneRom(source) {
  const rom = Buffer.from(source);
  rom.set([0xc3, 0x50, 0x01], 0x100);
  rom.set([
    0x3e, 0x80, 0xe0, 0x26,
    0x3e, 0x77, 0xe0, 0x24,
    0x3e, 0x11, 0xe0, 0x25,
    0x3e, 0x00, 0xe0, 0x10,
    0x3e, 0x80, 0xe0, 0x11,
    0x3e, 0xf0, 0xe0, 0x12,
    0x3e, 0xd6, 0xe0, 0x13,
    0x3e, 0x86, 0xe0, 0x14,
    0x18, 0xfe,
  ], 0x150);
  let globalChecksum = 0;
  for (let index = 0; index < rom.length; index += 1) {
    if (index !== 0x14e && index !== 0x14f) globalChecksum = (globalChecksum + rom[index]) & 0xffff;
  }
  rom[0x14e] = globalChecksum >>> 8;
  rom[0x14f] = globalChecksum & 0xff;
  return rom;
}

test("SameBoy 440 Hz tone fixture preserves PCM level, stereo routing, and destination scheduling", async ({ page }) => {
  const sourceRom = await readFile(path.resolve("artifacts/sameboy-build/game2048/source/2048.gb"));
  const toneRom = createToneRom(sourceRom);
  const runtimeSource = await readFile(path.resolve("player-origin/sameboy-build/sameboy-runtime.mjs"), "utf8");
  const coreJavaScript = await readFile(path.resolve("player-origin/public/sameboy/sameboy.js"));
  const coreWasm = await readFile(path.resolve("player-origin/public/sameboy/sameboy.wasm"));
  await page.addInitScript(() => {
    window.__audioCapture = { buffers: [], connections: [], starts: [], contextCount: 0 };
    window.AudioContext = class {
      state = "running";
      currentTime = 0;
      destination = { marker: "destination" };
      constructor() { window.__audioCapture.contextCount += 1; }
      addEventListener() {}
      createBuffer(channels, frames, sampleRate) {
        const data = Array.from({ length: channels }, () => new Float32Array(frames));
        const buffer = { numberOfChannels: channels, length: frames, sampleRate, duration: frames / sampleRate, getChannelData: (channel) => data[channel] };
        window.__audioCapture.buffers.push({ buffer, data });
        return buffer;
      }
      createBufferSource() {
        const capture = window.__audioCapture;
        const context = window.__audioCaptureContext;
        return {
          buffer: null,
          connect(target) { capture.connections.push(target === context.destination); },
          start(when) { capture.starts.push({ when, duration: this.buffer.duration }); context.currentTime = when + this.buffer.duration; },
          disconnect() {},
        };
      }
      resume() { return Promise.resolve(); }
    };
    const Original = window.AudioContext;
    window.AudioContext = class extends Original {
      constructor() { super(); window.__audioCaptureContext = this; }
    };
  });
  await page.route("**/sameboy.js", (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: coreJavaScript }));
  await page.route("**/sameboy.wasm", (route) => route.fulfill({ status: 200, contentType: "application/wasm", body: coreWasm }));
  await page.route("**/sameboy-runtime.mjs", (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: runtimeSource }));
  await page.route("**/2048.gb", (route) => route.fulfill({ status: 200, contentType: "application/octet-stream", body: toneRom }));
  await page.goto("http://127.0.0.1:3102/harness.html");
  await page.getByRole("button", { name: "Load legal 2048 fixture" }).click();
  await expect(page.locator("#status")).toContainText('"state":"ready"', { timeout: 20_000 });
  await page.evaluate(() => {
    for (let index = 0; index < 400; index += 1) window.runtime.runFrame();
    for (const button of [1 << 3, 1 << 7, 1 << 4, 1 << 6, 1 << 5, 1 << 8]) {
      window.runtime.setButtons(button);
      for (let index = 0; index < 30; index += 1) window.runtime.runFrame();
    }
    window.runtime.setButtons(0);
    for (let index = 0; index < 60; index += 1) window.runtime.runFrame();
  });

  const measured = await page.evaluate(() => {
    const capture = window.__audioCapture;
    const buffers = capture.buffers;
    const channelStats = (samples) => {
      let sumSquares = 0;
      let sum = 0;
      let peak = 0;
      let minimum = Infinity;
      let nonzero = 0;
      let zeroCrossings = 0;
      let previous = samples[0];
      const values = new Set();
      for (const sample of samples) {
        const magnitude = Math.abs(sample);
        sumSquares += sample * sample;
        sum += sample;
        peak = Math.max(peak, magnitude);
        minimum = Math.min(minimum, sample);
        if (magnitude > 1e-5) nonzero += 1;
        if ((sample < 0 && previous >= 0) || (sample >= 0 && previous < 0)) zeroCrossings += 1;
        if (values.size < 32) values.add(sample);
        previous = sample;
      }
      return { rms: Math.sqrt(sumSquares / samples.length), mean: sum / samples.length, minimum, peak, nonzeroRatio: nonzero / samples.length, zeroCrossings, distinctValues: values.size };
    };
    const first = buffers.at(-1);
    const [left, right] = first.data;
    const leftStats = channelStats(left);
    const rightStats = channelStats(right);
    const rawLeftStats = channelStats(Float32Array.from(left, (sample) => Math.round(sample * 32768)));
    const tail = buffers.slice(-60);
    const tailSamples = Float32Array.from(tail.flatMap(({ data }) => [...data[0]]));
    const tailStats = channelStats(tailSamples);
    let maxChannelDifference = 0;
    for (let index = 0; index < left.length; index += 1) maxChannelDifference = Math.max(maxChannelDifference, Math.abs(left[index] - right[index]));
    const gaps = capture.starts.slice(1).map((entry, index) => entry.when - (capture.starts[index].when + capture.starts[index].duration));
    let maxBoundaryJump = 0;
    let maxInternalStep = 0;
    let silentBuffers = 0;
    for (let index = 0; index < buffers.length; index += 1) {
      const samples = buffers[index].data[0];
      let sumSquares = 0;
      for (let offset = 0; offset < samples.length; offset += 1) {
        sumSquares += samples[offset] * samples[offset];
        if (offset) maxInternalStep = Math.max(maxInternalStep, Math.abs(samples[offset] - samples[offset - 1]));
      }
      if (Math.sqrt(sumSquares / samples.length) < 1e-5) silentBuffers += 1;
      if (index) {
        const previous = buffers[index - 1].data[0];
        maxBoundaryJump = Math.max(maxBoundaryJump, Math.abs(samples[0] - previous[previous.length - 1]));
      }
    }
    return {
      contextCount: capture.contextCount,
      bufferCount: buffers.length,
      framesCaptured: buffers.reduce((sum, entry) => sum + entry.buffer.length, 0),
      perBufferFrames: [...new Set(buffers.map(({ buffer }) => buffer.length))],
      channels: first.buffer.numberOfChannels,
      sampleRate: first.buffer.sampleRate,
      frames: first.buffer.length,
      left: leftStats,
      right: rightStats,
      rawLeft: rawLeftStats,
      toneHzAcrossTail: tailStats.zeroCrossings * first.buffer.sampleRate / (2 * tailSamples.length),
      durationSeconds: first.buffer.duration,
      estimatedToneHz: leftStats.zeroCrossings * first.buffer.sampleRate / (2 * first.buffer.length),
      maxChannelDifference,
      directDestinationConnections: capture.connections.filter(Boolean).length,
      badConnections: capture.connections.filter((connected) => !connected).length,
      maxScheduleGapSeconds: Math.max(0, ...gaps),
      maxBoundaryJump,
      maxInternalStep,
      silentBuffers,
      monotonicStarts: capture.starts.every((entry, index) => index === 0 || entry.when >= capture.starts[index - 1].when),
    };
  });
  console.log(`SameBoy tone signal: ${JSON.stringify(measured)}`);
  expect(measured.contextCount).toBe(1);
  expect(measured.bufferCount).toBeGreaterThan(5);
  expect(measured.channels).toBe(2);
  expect(measured.sampleRate).toBe(48_000);
  expect(measured.frames).toBeGreaterThan(700);
  expect(measured.frames).toBeLessThan(900, "the APU must not saturate the per-frame bridge buffer");
  expect(measured.left.rms).toBeGreaterThan(0.03);
  expect(measured.left.peak).toBeGreaterThan(0.1);
  expect(measured.left.nonzeroRatio).toBeGreaterThan(0.95);
  expect(measured.left.zeroCrossings).toBeGreaterThan(5, "the known tone must vary within a buffer");
  expect(measured.left.distinctValues).toBeGreaterThan(2);
  expect(measured.estimatedToneHz).toBeGreaterThan(350);
  expect(measured.estimatedToneHz).toBeLessThan(500);
  expect(measured.toneHzAcrossTail).toBeGreaterThan(395);
  expect(measured.toneHzAcrossTail).toBeLessThan(485);
  expect(measured.rawLeft.rms / 32768).toBeCloseTo(measured.left.rms, 4);
  expect(measured.rawLeft.peak / 32768).toBeCloseTo(measured.left.peak, 4);
  expect(measured.durationSeconds).toBeGreaterThan(0.014);
  expect(measured.durationSeconds).toBeLessThan(0.019);
  expect(measured.right.rms).toBeGreaterThan(0.03);
  expect(measured.maxChannelDifference).toBeLessThan(0.01);
  expect(measured.directDestinationConnections).toBeGreaterThan(5);
  expect(measured.badConnections).toBe(0);
  expect(measured.maxScheduleGapSeconds).toBeLessThan(0.001);
  expect(measured.silentBuffers).toBeLessThanOrEqual(5, "only initial boot frames may be silent before the tone begins");
  expect(measured.maxBoundaryJump).toBeLessThan(measured.maxInternalStep * 1.5, "frame boundaries must not add a larger discontinuity than the waveform itself");
  expect(measured.monotonicStarts).toBe(true);
});

test("iframe test sound reports Safari audio-session, running state, and analyser output", async ({ page }) => {
  const sourceRom = await readFile(path.resolve("artifacts/sameboy-build/game2048/source/2048.gb"));
  const toneRom = createToneRom(sourceRom);
  const host = `<!doctype html><meta name="referrer" content="strict-origin"><script>
    window.__audioDiagnosticMessages = [];
    addEventListener("message", async (event) => {
      if (event.data?.type === "diagnostic") window.__audioDiagnosticMessages.push(event.data);
      if (event.data?.type !== "frame-ready" || window.__launchSent) return;
      window.__launchSent = true;
      const rom = await fetch("/test-tone.gb").then((response) => response.blob());
      event.source.postMessage({ type: "pixzer-launch", nonce: "11111111-2222-4333-8444-555555555555", consoleId: "gb", core: "sameboy", rom, diagnosticsEnabled: true }, event.origin);
    });
  </script><iframe allow="autoplay" referrerpolicy="origin" sandbox="allow-scripts allow-same-origin" src="/sameboy-frame.html"></iframe>`;
  await page.addInitScript(() => {
    const sessionListeners = [];
    const audioSession = {
      type: "ambient",
      state: "inactive",
      addEventListener(type, listener) { if (type === "statechange") sessionListeners.push(listener); },
      setState(state) { this.state = state; for (const listener of sessionListeners) listener(); },
    };
    Object.defineProperty(navigator, "audioSession", { configurable: true, value: audioSession });
    window.__audioDiagnosticCapture = { contextCount: 0, analyzerToDestination: false, resumeCalls: 0, starts: 0 };
    window.AudioContext = class {
      state = "suspended";
      sampleRate = 44_100;
      currentTime = 0;
      destination = { name: "destination" };
      listeners = [];
      constructor() { window.__audioDiagnosticCapture.contextCount += 1; window.__audioDiagnosticContext = this; }
      addEventListener(type, listener) { if (type === "statechange") this.listeners.push(listener); }
      resume() {
        window.__audioDiagnosticCapture.resumeCalls += 1;
        this.state = "running";
        for (const listener of this.listeners) listener();
        return Promise.resolve();
      }
      createBuffer(channels, frames, sampleRate) {
        const data = Array.from({ length: channels }, () => new Float32Array(frames));
        return { numberOfChannels: channels, length: frames, sampleRate, duration: frames / sampleRate, getChannelData: (channel) => data[channel] };
      }
      createBufferSource() { return { buffer: null, connect() {}, start() {}, disconnect() {} }; }
      createGain() { return { gain: { value: 1 }, connect() {}, disconnect() {} }; }
      createOscillator() {
        const capture = window.__audioDiagnosticCapture;
        return {
          frequency: { value: 0 },
          connect() {},
          start() { capture.starts += 1; window.__testToneStarted = true; audioSession.setState("active"); },
          stop() {},
          disconnect() {},
        };
      }
      createAnalyser() {
        const capture = window.__audioDiagnosticCapture;
        return {
          fftSize: 2048,
          connect(target) { capture.analyzerToDestination = target === window.__audioDiagnosticContext.destination; },
          disconnect() {},
          getFloatTimeDomainData(samples) {
            for (let index = 0; index < samples.length; index += 1) samples[index] = window.__testToneStarted ? 0.12 * Math.sin(2 * Math.PI * 440 * index / 44_100) : 0;
          },
        };
      }
    };
  });
  await page.route("http://127.0.0.1:3101/audio-test-host.html", (route) => route.fulfill({ status: 200, contentType: "text/html", body: host }));
  await page.route("http://127.0.0.1:3101/test-tone.gb", (route) => route.fulfill({ status: 200, contentType: "application/octet-stream", body: toneRom }));
  await page.goto("http://127.0.0.1:3101/audio-test-host.html");
  const frame = page.frame({ url: /sameboy-frame\.html/ });
  expect(frame).toBeTruthy();
  await frame?.locator("#status").waitFor({ state: "detached", timeout: 20_000 });
  const testSound = frame?.getByRole("button", { name: "Test sound" });
  await expect(testSound).toBeVisible();
  await testSound?.click();
  await expect(frame?.locator("#audio-test-status")).toContainText("signal detected", { timeout: 3_000 });
  await expect(frame?.locator("#audio-test-status")).toContainText("context=running 44100Hz");
  await expect(frame?.locator("#audio-test-status")).toContainText("audioSession=playback/active");
  await expect(frame?.locator("#audio-test-status")).toContainText("analyser to destination RMS=0.0850 peak=0.1200");
  const captured = await frame?.evaluate(() => ({ ...window.__audioDiagnosticCapture, audioSessionType: navigator.audioSession.type, audioContextState: window.__audioDiagnosticContext.state }));
  expect(captured).toEqual({ contextCount: 1, analyzerToDestination: true, resumeCalls: 1, starts: 1, audioSessionType: "playback", audioContextState: "running" });
});
