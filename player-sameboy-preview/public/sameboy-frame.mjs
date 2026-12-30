const statusNode = document.querySelector("#status");
const canvas = document.querySelector("#screen");
const parentOrigin = document.referrer ? new URL(document.referrer).origin : "";
const validNonce = (value) => typeof value === "string" && /^[a-f0-9-]{36}$/i.test(value);
let nonce = "";
let runtime = null;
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

function resumeAudio() {
  void runtime?.resumeAudio?.();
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
  await new Promise((resolve, reject) => {
    window.Module = {
      onRuntimeInitialized: () => {
        diagnostic("wasm-initialized", { stage: "create-audio-and-core" });
        resolve(window.Module);
      },
      onAbort: () => reject(new Error("wasm-runtime-failed")),
    };
    const script = document.createElement("script");
    script.src = new URL("/sameboy/sameboy.js", location.origin).href;
    script.onerror = () => reject(new Error("core-load-failed"));
    document.head.append(script);
  });
  return window.Module;
}

async function start(message) {
  startupStage = "validate-launch";
  if (message.consoleId !== "gb" && message.consoleId !== "gbc") throw new Error("core-load-failed");
  if (message.core !== "sameboy" || !(message.rom instanceof Blob) || !message.rom.size || message.rom.size > 16 * 1024 * 1024) throw new Error("rom-load-failed");
  diagnostic("rom-received", { stage: startupStage });
  statusNode.textContent = "Loading Game Boy engine";
  startupStage = "load-runtime-module";
  const [{ createSameBoyRuntime }, coreModule] = await Promise.all([import("/sameboy/sameboy-runtime.mjs"), createCoreModule()]);
  startupStage = "create-audio-and-core";
  const Audio = window.AudioContext || window.webkitAudioContext;
  const audioContext = Audio ? new Audio() : null;
  runtime = await createSameBoyRuntime({ createModule: () => Promise.resolve(coreModule), canvas, audioContext });
  if (diagnosticsEnabled) window.__sameBoyRuntime = runtime;
  startupStage = "load-rom-bytes";
  const rom = new Uint8Array(await message.rom.arrayBuffer());
  await runtime.loadRom(rom);
  diagnostic("rom-loaded", { stage: startupStage });
  startupStage = "restore-initial-saves";
  if (message.initialBattery instanceof Blob && message.initialBattery.size) runtime.restoreBattery(new Uint8Array(await message.initialBattery.arrayBuffer()));
  if (message.initialState instanceof Blob && message.initialState.size) runtime.restoreState(new Uint8Array(await message.initialState.arrayBuffer()));
  startupStage = "run-first-frame";
  runtime.runFrame();
  startupStage = "ready";
  statusNode.remove();
  diagnostic("execution-started", { stage: "run-first-frame" });
  send("status", { status: "ready" });
  diagnostic("sameboy-frame-ready");
  requestAnimationFrame(tick);
}

document.addEventListener("keydown", (event) => {
  if (!nonce || event.metaKey || event.ctrlKey || event.altKey) return;
  resumeAudio();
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
      const internalError = error instanceof Error && ["core-load-failed", "rom-load-failed", "wasm-runtime-failed"].includes(error.message)
        ? error.message
        : error instanceof RangeError ? "invalid-rom-payload"
          : error instanceof TypeError ? "sameboy-core-init-failed"
            : "runtime-error";
      diagnostic("runtime-error", { stage: startupStage, internalError });
      reportError(internalError === "rom-load-failed" ? "rom-load-failed" : "core-load-failed", internalError);
    });
    return;
  }
  if (!nonce || message.nonce !== nonce) return;
  if (message.type === "pixzer-input" && Number.isInteger(message.inputIndex) && message.inputIndex >= 0 && message.inputIndex < 16 && Number.isInteger(message.inputValue)) {
    if (message.inputValue) resumeAudio();
    const bit = 1 << message.inputIndex;
    if (message.inputValue) mask |= bit;
    else mask &= ~bit;
    runtime?.setButtons(mask);
  } else if (message.type === "pixzer-command") {
    if (message.command === "pause") paused = true;
    else if (message.command === "resume") paused = false;
    else if (message.command === "restart") runtime?.reset();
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
window.addEventListener("pointerdown", resumeAudio, { passive: true });
if (parentOrigin) window.parent.postMessage({ type: "frame-ready" }, parentOrigin);
