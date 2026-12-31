const statusNode = document.querySelector("#status");
const canvas = document.querySelector("#screen");
const audioButton = document.querySelector("#audio-enable");
const audioTestButton = document.querySelector("#audio-test");
const audioElementTestButton = document.querySelector("#audio-element-test");
const audioTestStatus = document.querySelector("#audio-test-status");
const parentOrigin = document.referrer ? new URL(document.referrer).origin : "";
const validNonce = (value) => typeof value === "string" && /^[a-f0-9-]{36}$/i.test(value);
const MAX_AUTOMATIC_AUDIO_RESUME_ATTEMPTS = 5;
let nonce = "";
let runtime = null;
let audioContext = null;
let audioResumePending = false;
let automaticAudioResumeAttempts = 0;
let audioManualAttemptUsed = false;
let audioResumeFailed = false;
let paused = false;
let mask = 0;
let lastFrame = 0;
let diagnosticsEnabled = false;
let startupStage = "waiting-for-launch";

function send(type, detail = {}) {
  if (nonce && parentOrigin) window.parent.postMessage({ type, nonce, ...detail }, parentOrigin);
}

function diagnostic(code, detail) {
  if (diagnosticsEnabled) send("diagnostic", { code, ...(detail ? { detail } : {}) });
}

function operation(name, event, detail = {}) {
  if (!diagnosticsEnabled) return;
  send("diagnostic", { code: "operation", operation: name, operationEvent: event, ...detail });
}

function sanitizedInternalError(error) {
  if (error instanceof Error && ["core-load-failed", "rom-load-failed", "wasm-runtime-failed"].includes(error.message)) return error.message;
  if (error instanceof RangeError) return "invalid-rom-payload";
  if (error instanceof TypeError) return "sameboy-core-init-failed";
  return "runtime-error";
}

async function measureOperation(name, work) {
  const startedAt = performance.now();
  operation(name, "started");
  try {
    const result = await work();
    operation(name, "completed", { durationMs: Math.max(0, Math.round(performance.now() - startedAt)) });
    return result;
  } catch (error) {
    operation(name, "failed", {
      durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
      internalError: sanitizedInternalError(error),
    });
    throw error;
  }
}

function updateAudioButton() {
  const needsResume = Boolean(audioContext && audioContext.state !== "running" && audioContext.state !== "closed");
  const manualActivationAvailable = audioResumeFailed && automaticAudioResumeAttempts >= MAX_AUTOMATIC_AUDIO_RESUME_ATTEMPTS && !audioManualAttemptUsed;
  audioButton.hidden = !runtime || !needsResume || !manualActivationAvailable;
  audioTestButton.hidden = !runtime || !diagnosticsEnabled;
  audioElementTestButton.hidden = !runtime || !diagnosticsEnabled;
  audioButton.disabled = audioResumePending;
  audioButton.textContent = "Enable sound";
  audioButton.setAttribute("aria-label", audioButton.textContent);
}

function createTestWav() {
  const sampleRate = 48000;
  const sampleCount = sampleRate;
  const dataBytes = sampleCount * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  const text = (offset, value) => { for (let index = 0; index < value.length; index += 1) view.setUint8(offset + index, value.charCodeAt(index)); };
  text(0, "RIFF"); view.setUint32(4, 36 + dataBytes, true); text(8, "WAVE");
  text(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  text(36, "data"); view.setUint32(40, dataBytes, true);
  for (let sample = 0; sample < sampleCount; sample += 1) view.setInt16(44 + sample * 2, Math.round(Math.sin((2 * Math.PI * 440 * sample) / sampleRate) * 0.12 * 32767), true);
  return new Blob([buffer], { type: "audio/wav" });
}

function runHtmlAudioTestFromGesture() {
  if (!diagnosticsEnabled || !runtime) return;
  const startedAt = performance.now();
  const audio = new Audio();
  const objectUrl = URL.createObjectURL(createTestWav());
  audio.preload = "auto";
  audio.volume = 1;
  audio.src = objectUrl;
  let playSettled = false;
  const report = (event, error) => {
    const state = audioPlatformState();
    const errorName = error instanceof Error && ["NotAllowedError", "NotSupportedError", "AbortError", "SecurityError", "EncodingError"].includes(error.name) ? error.name : error ? "MediaError" : undefined;
    const detail = {
      audioPath: "iframe", event, ...state,
      audioElementReadyState: audio.readyState,
      audioElementNetworkState: audio.networkState,
      audioElementCurrentTime: Math.min(10, Math.max(0, Number.isFinite(audio.currentTime) ? audio.currentTime : 0)),
      audioElementDuration: Number.isFinite(audio.duration) ? Math.min(10, Math.max(0, audio.duration)) : null,
      durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
      ...(errorName ? { audioElementErrorName: errorName } : {}),
    };
    diagnostic("html-audio-test", detail);
    audioTestStatus.hidden = false;
    audioTestStatus.textContent = `HTMLAudioElement ${event}; context=${state.contextState}; ready=${audio.readyState}; network=${audio.networkState}; ${errorName ?? "play() result recorded"}`;
  };
  audio.addEventListener("ended", () => report("ended"), { once: true });
  audio.addEventListener("error", () => { if (!playSettled) { playSettled = true; report("rejected", new Error("MediaError")); } }, { once: true });
  let playPromise;
  try {
    // Invoke play synchronously in this iframe's trusted touch/click handler.
    playPromise = audio.play();
  } catch (error) {
    playSettled = true;
    report("rejected", error);
    URL.revokeObjectURL(objectUrl);
    return;
  }
  report("started");
  void playPromise.then(() => {
    if (playSettled) return;
    playSettled = true;
    report("resolved");
  }).catch((error) => {
    if (playSettled) return;
    playSettled = true;
    report("rejected", error);
  });
  setTimeout(() => {
    if (!playSettled) report("timed-out");
    audio.pause(); audio.removeAttribute("src"); audio.load(); URL.revokeObjectURL(objectUrl);
  }, 4000);
}

function audioPlatformState() {
  const session = navigator.audioSession;
  return {
    contextState: audioContext?.state ?? "unavailable",
    contextSampleRate: audioContext?.sampleRate ?? null,
    audioSessionAvailable: Boolean(session),
    audioSessionType: typeof session?.type === "string" ? session.type : "unavailable",
    audioSessionState: typeof session?.state === "string" ? session.state : "unavailable",
  };
}

function requestPlaybackAudioSession() {
  const session = navigator.audioSession;
  if (!session) return false;
  try {
    session.type = "playback";
    return session.type === "playback";
  } catch {
    return false;
  }
}

function reportAudioPlatformState(reason) {
  if (!diagnosticsEnabled) return;
  const state = audioPlatformState();
  diagnostic("audio-platform-state", { reason, ...state });
  if (!audioTestStatus.hidden) {
    audioTestStatus.textContent = `${reason}: context=${state.contextState} ${state.contextSampleRate ?? "?"}Hz; audioSession=${state.audioSessionAvailable ? `${state.audioSessionType}/${state.audioSessionState}` : "unavailable"}`;
  }
}

function resumeAudioFromGesture(event, manualActivation = false) {
  const target = event?.target;
  const manual = manualActivation || (target instanceof Node && audioButton.contains(target));
  if (!runtime || audioContext?.state === "running" || audioResumePending) return;
  if (manual) {
    if (!audioResumeFailed || automaticAudioResumeAttempts < MAX_AUTOMATIC_AUDIO_RESUME_ATTEMPTS || audioManualAttemptUsed) return;
    audioManualAttemptUsed = true;
  } else {
    if (automaticAudioResumeAttempts >= MAX_AUTOMATIC_AUDIO_RESUME_ATTEMPTS) return;
    automaticAudioResumeAttempts += 1;
  }
  audioResumeFailed = false;
  try {
    // Keep this call directly inside the trusted iframe gesture handler.
    requestPlaybackAudioSession();
    runtime?.resumeAudio?.();
  } catch {
    audioResumeFailed = automaticAudioResumeAttempts >= MAX_AUTOMATIC_AUDIO_RESUME_ATTEMPTS;
    updateAudioButton();
  }
}

function runTestSoundFromGesture() {
  if (!diagnosticsEnabled || !runtime || !audioContext || !audioTestStatus) return;
  const sessionTypeRequested = requestPlaybackAudioSession();
  // resumeAudio invokes AudioContext.resume synchronously before returning its
  // promise, preserving Safari's user activation. Do not await it here.
  runtime.resumeAudio?.();

  let oscillator;
  let gain;
  let analyser;
  try {
    oscillator = audioContext.createOscillator();
    gain = audioContext.createGain();
    analyser = audioContext.createAnalyser();
    analyser.fftSize = 2048;
    oscillator.frequency.value = 440;
    gain.gain.value = 0.12;
    oscillator.connect(gain);
    gain.connect(analyser);
    analyser.connect(audioContext.destination);
    oscillator.start();
  } catch {
    audioTestStatus.hidden = false;
    audioTestStatus.textContent = `Test tone setup failed; context=${audioContext.state}; audioSession=${audioPlatformState().audioSessionType}`;
    return;
  }

  const startedAt = performance.now();
  const samples = new Float32Array(analyser.fftSize);
  let maxRms = 0;
  let maxPeak = 0;
  let finished = false;
  audioTestStatus.hidden = false;
  audioTestStatus.textContent = `Starting 440 Hz test; context=${audioContext.state}; audioSession=${audioPlatformState().audioSessionType}`;
  diagnostic("audio-test-tone", { event: "started", ...audioPlatformState(), sessionTypeRequested });

  const finish = () => {
    if (finished) return;
    finished = true;
    clearInterval(pollTimer);
    clearTimeout(timeoutTimer);
    try { oscillator.stop(); } catch { /* Already stopped by the audio device. */ }
    oscillator.disconnect();
    gain.disconnect();
    analyser.disconnect();
    const state = audioPlatformState();
    const signalDetected = maxRms > 0.005;
    audioTestStatus.textContent = `440 Hz test: context=${state.contextState} ${state.contextSampleRate ?? "?"}Hz; audioSession=${state.audioSessionAvailable ? `${state.audioSessionType}/${state.audioSessionState}` : "unavailable"}; analyser to destination RMS=${maxRms.toFixed(4)} peak=${maxPeak.toFixed(4)}; ${signalDetected ? "signal detected" : "no analyser signal"} (${Math.round(performance.now() - startedAt)} ms)`;
    diagnostic("audio-test-tone", { event: signalDetected ? "completed" : "no-signal", ...state, rms: Number(maxRms.toFixed(4)), peak: Number(maxPeak.toFixed(4)), durationMs: Math.max(0, Math.round(performance.now() - startedAt)) });
  };
  const pollTimer = setInterval(() => {
    analyser.getFloatTimeDomainData(samples);
    let sumSquares = 0;
    let peak = 0;
    for (const sample of samples) {
      sumSquares += sample * sample;
      peak = Math.max(peak, Math.abs(sample));
    }
    maxRms = Math.max(maxRms, Math.sqrt(sumSquares / samples.length));
    maxPeak = Math.max(maxPeak, peak);
    if (maxRms > 0.005 || performance.now() - startedAt >= 1500) finish();
  }, 80);
  const timeoutTimer = setTimeout(finish, 1700);
}

function reportError(code, internalError) {
  statusNode.textContent = code === "rom-load-failed" ? "The stored game could not be loaded." : "Game Boy engine failed to start.";
  send("status", { status: "error", errorCode: code, diagnosticStage: startupStage, internalError });
}

function tick(time) {
  if (!runtime) return;
  if (!paused && time - lastFrame >= 15) {
    lastFrame = time;
    runtime.runFrame();
  }
  requestAnimationFrame(tick);
}

async function createCoreModule() {
  const wasmStartedAt = performance.now();
  const scriptStartedAt = performance.now();
  let wasmSettled = false;
  operation("wasm-runtime", "started");
  operation("core-script", "started");
  await new Promise((resolve, reject) => {
    window.Module = {
      onRuntimeInitialized: () => {
        if (!wasmSettled) {
          wasmSettled = true;
          operation("wasm-runtime", "completed", { durationMs: Math.max(0, Math.round(performance.now() - wasmStartedAt)) });
        }
        diagnostic("wasm-initialized", { stage: "create-audio-and-core" });
        resolve(window.Module);
      },
      onAbort: () => {
        if (!wasmSettled) {
          wasmSettled = true;
          operation("wasm-runtime", "failed", { durationMs: Math.max(0, Math.round(performance.now() - wasmStartedAt)), internalError: "wasm-runtime-failed" });
        }
        reject(new Error("wasm-runtime-failed"));
      },
    };
    const script = document.createElement("script");
    script.src = new URL("/sameboy/sameboy.js", location.origin).href;
    script.onload = () => operation("core-script", "completed", { durationMs: Math.max(0, Math.round(performance.now() - scriptStartedAt)) });
    script.onerror = () => {
      operation("core-script", "failed", { durationMs: Math.max(0, Math.round(performance.now() - scriptStartedAt)), internalError: "core-load-failed" });
      if (!wasmSettled) {
        wasmSettled = true;
        operation("wasm-runtime", "failed", { durationMs: Math.max(0, Math.round(performance.now() - wasmStartedAt)), internalError: "core-load-failed" });
      }
      reject(new Error("core-load-failed"));
    };
    document.head.append(script);
  });
  return window.Module;
}

async function start(message) {
  startupStage = "validate-launch";
  await measureOperation("launch-validation", () => {
    if (message.consoleId !== "gb" && message.consoleId !== "gbc") throw new Error("core-load-failed");
    if (message.core !== "sameboy" || !(message.rom instanceof Blob) || !message.rom.size || message.rom.size > 16 * 1024 * 1024) throw new Error("rom-load-failed");
  });
  diagnostic("rom-received", { stage: startupStage });
  statusNode.textContent = "Loading Game Boy engine";
  startupStage = "load-runtime-module";
  const [{ createSameBoyRuntime }, coreModule] = await Promise.all([
    measureOperation("runtime-module", () => import("/sameboy/sameboy-runtime.mjs")),
    createCoreModule(),
  ]);
  startupStage = "create-audio-and-core";
  try {
    audioContext = await measureOperation("audio-context", () => {
      const Audio = window.AudioContext || window.webkitAudioContext;
      return Audio ? new Audio() : null;
    });
  } catch {
    // Audio setup is optional; it must never block the game runtime.
    audioContext = null;
  }
  const playbackSessionRequested = requestPlaybackAudioSession();
  audioContext?.addEventListener?.("statechange", () => {
    if (audioContext?.state === "running") {
      audioResumePending = false;
      audioResumeFailed = false;
    }
    reportAudioPlatformState("AudioContext statechange");
    updateAudioButton();
  });
  navigator.audioSession?.addEventListener?.("statechange", () => reportAudioPlatformState("audioSession statechange"));
  document.addEventListener("visibilitychange", () => reportAudioPlatformState(`page ${document.visibilityState}`));
  window.addEventListener("pageshow", () => reportAudioPlatformState("pageshow"));
  if (diagnosticsEnabled) diagnostic("audio-platform-state", { reason: "context-created", ...audioPlatformState(), playbackSessionRequested });
  updateAudioButton();
  runtime = await measureOperation("sameboy-runtime", () => createSameBoyRuntime({
    createModule: () => Promise.resolve(coreModule),
    canvas,
    audioContext,
    soundEnabled: message.soundEnabled !== false,
    onDiagnostic: ({ operation: operationName, event, durationMs, internalError }) => {
      if (operationName === "audio-resume") {
        if (event === "started") {
          audioResumePending = true;
          audioResumeFailed = false;
        } else if (event === "completed") {
          audioResumePending = false;
          audioResumeFailed = false;
        } else if (event === "pending") {
          // A fresh direct touch can retry; the CTA stays hidden until the
          // bounded automatic attempt budget has been used.
          audioResumePending = false;
          audioResumeFailed = automaticAudioResumeAttempts >= MAX_AUTOMATIC_AUDIO_RESUME_ATTEMPTS;
        } else if (event === "failed") {
          audioResumePending = false;
          audioResumeFailed = automaticAudioResumeAttempts >= MAX_AUTOMATIC_AUDIO_RESUME_ATTEMPTS;
        }
        updateAudioButton();
      }
      operation(operationName, event, {
        ...(durationMs === undefined ? {} : { durationMs }),
        ...(internalError === undefined ? {} : { internalError }),
      });
    },
  }));
  updateAudioButton();
  // Try delegated autoplay once after creating the core. This is best-effort:
  // it never gates ROM loading or frame execution; Safari can still require
  // the visible in-frame Enable sound fallback for a cross-origin player.
  if (audioContext && audioContext.state !== "running") resumeAudioFromGesture();
  audioTestButton.addEventListener("pointerdown", (event) => {
    if (!diagnosticsEnabled) return;
    event.preventDefault();
    event.stopPropagation();
    runTestSoundFromGesture();
  }, { passive: false });
  audioTestButton.addEventListener("click", (event) => {
    if (event.detail === 0) runTestSoundFromGesture();
  });
  audioElementTestButton.addEventListener("pointerdown", (event) => {
    if (!diagnosticsEnabled) return;
    event.preventDefault();
    event.stopPropagation();
    runHtmlAudioTestFromGesture();
  }, { passive: false });
  audioElementTestButton.addEventListener("click", (event) => {
    if (event.detail === 0) runHtmlAudioTestFromGesture();
  });
  audioButton.addEventListener("click", (event) => {
    // Pointer activation already ran on pointerdown; this keeps assistive
    // activation working without issuing a second resume call for one tap.
    if (event.detail === 0) resumeAudioFromGesture(undefined, true);
  });
  if (diagnosticsEnabled) window.__sameBoyRuntime = runtime;
  startupStage = "load-rom-bytes";
  const romBytes = await measureOperation("rom-bytes", () => message.rom.arrayBuffer());
  const rom = new Uint8Array(romBytes);
  await measureOperation("sameboy-load-rom", () => runtime.loadRom(rom));
  diagnostic("rom-loaded", { stage: startupStage });
  startupStage = "restore-initial-saves";
  if (message.initialBattery instanceof Blob && message.initialBattery.size) {
    await measureOperation("initial-battery", async () => runtime.restoreBattery(new Uint8Array(await message.initialBattery.arrayBuffer())));
  }
  if (message.initialState instanceof Blob && message.initialState.size) {
    await measureOperation("initial-state", async () => runtime.restoreState(new Uint8Array(await message.initialState.arrayBuffer())));
  }
  startupStage = "run-first-frame";
  await measureOperation("first-frame", () => runtime.runFrame());
  startupStage = "ready";
  statusNode.remove();
  diagnostic("execution-started", { stage: "run-first-frame" });
  send("status", { status: "ready" });
  diagnostic("sameboy-frame-ready");
  requestAnimationFrame(tick);
}

document.addEventListener("keydown", (event) => {
  if (!nonce || event.metaKey || event.ctrlKey || event.altKey) return;
  resumeAudioFromGesture();
  event.preventDefault();
  event.stopImmediatePropagation();
  send("key-input", { code: event.code, pressed: true });
}, true);

document.addEventListener("keyup", (event) => {
  if (!nonce || event.metaKey || event.ctrlKey || event.altKey) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  send("key-input", { code: event.code, pressed: false });
}, true);

window.addEventListener("message", (event) => {
  if (event.source !== window.parent || event.origin !== parentOrigin || !event.data || typeof event.data !== "object") return;
  const message = event.data;
  if (message.type === "pixzer-launch" && !nonce && validNonce(message.nonce)) {
    nonce = message.nonce;
    diagnosticsEnabled = message.diagnosticsEnabled === true;
    statusNode.textContent = "Starting Game Boy";
    send("status", { status: "loading" });
    start(message).catch((error) => {
      const internalError = sanitizedInternalError(error);
      diagnostic("runtime-error", { stage: startupStage, internalError });
      reportError(internalError === "rom-load-failed" ? "rom-load-failed" : "core-load-failed", internalError);
    });
    return;
  }
  if (!nonce || message.nonce !== nonce) return;
  if (message.type === "pixzer-input" && Number.isInteger(message.inputIndex) && message.inputIndex >= 0 && message.inputIndex < 16 && Number.isInteger(message.inputValue)) {
    const bit = 1 << message.inputIndex;
    if (message.inputValue) mask |= bit;
    else mask &= ~bit;
    runtime?.setButtons(mask);
  } else if (message.type === "pixzer-command") {
    if (message.command === "pause") paused = true;
    else if (message.command === "resume") paused = false;
    else if (message.command === "restart") runtime?.reset();
    else if (message.command === "sound" && typeof message.enabled === "boolean") runtime?.setSoundEnabled(message.enabled);
    else if (message.command === "shutdown") {
      try { if (runtime) send("save-state", { payload: runtime.saveState() }); } catch { /* Keep prior local saves if final snapshot is unavailable. */ }
      try { if (runtime) send("save-battery", { payload: runtime.saveBattery() }); } catch { /* Battery preservation is best effort. */ }
      try { runtime?.dispose(); } catch { /* Continue releasing browser resources. */ }
      runtime = null;
      if (audioContext && audioContext.state !== "closed") void audioContext.close().catch(() => {});
      send("frame-exit");
    }
    else if (message.command === "save") {
      if (runtime) send("save-state", { payload: runtime.saveState() });
      if (runtime) send("save-battery", { payload: runtime.saveBattery() });
    } else if (message.command === "load") {
      send("request-load-state");
      send("request-load-battery");
    }
  } else if (message.type === "pixzer-load-state" && message.payload instanceof Uint8Array) {
    try { runtime?.restoreState(message.payload); } catch { reportError("emulator-failed"); }
  } else if (message.type === "pixzer-load-battery" && message.payload instanceof Uint8Array) {
    try { runtime?.restoreBattery(message.payload); } catch { reportError("emulator-failed"); }
  }
});

window.addEventListener("pagehide", () => {
  runtime?.dispose();
  runtime = null;
});
window.addEventListener("pointerdown", resumeAudioFromGesture, { passive: true });
if (parentOrigin) window.parent.postMessage({ type: "frame-ready" }, parentOrigin);
