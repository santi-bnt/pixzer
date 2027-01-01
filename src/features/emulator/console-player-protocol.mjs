// N64 states from the pinned Mupen64Plus-Next build are ~16.01 MiB.
// Keep a strict bounded payload while allowing that verified snapshot size.
const MAX_SAVE_BYTES = 20 * 1024 * 1024;
const SAFE_ERRORS = new Set([
  "rom-load-failed",
  "core-load-failed",
  "firmware-required",
  "firmware-invalid",
  "unsupported-browser",
  "emulator-failed",
]);

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isBytes(value) {
  if (value instanceof Uint8Array)
    return value.byteLength > 0 && value.byteLength <= MAX_SAVE_BYTES;
  return (
    value instanceof ArrayBuffer &&
    value.byteLength > 0 &&
    value.byteLength <= MAX_SAVE_BYTES
  );
}

/** Accept only a separate HTTPS player origin, with HTTP limited to local dev hosts. */
export function resolvePlayerOrigin(configuredOrigin, appOrigin) {
  if (typeof configuredOrigin !== "string" || !configuredOrigin) return null;
  try {
    const parsed = new URL(configuredOrigin);
    const local =
      parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
    if (
      (parsed.protocol !== "https:" &&
        !(local && parsed.protocol === "http:")) ||
      parsed.username ||
      parsed.password ||
      parsed.pathname !== "/" ||
      parsed.search ||
      parsed.hash ||
      parsed.origin === appOrigin
    )
      return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

/** Keep the direct SameBoy iframe origin independent from the multi-console player. */
export function resolveConsolePlayerOrigin(
  consoleId,
  engine,
  emulatorOrigin,
  sameBoyOrigin,
  appOrigin,
) {
  const emulatorPlayerOrigin = resolvePlayerOrigin(emulatorOrigin, appOrigin);
  if (engine !== "sameboy-direct" || (consoleId !== "gb" && consoleId !== "gbc"))
    return emulatorPlayerOrigin;
  return resolvePlayerOrigin(sameBoyOrigin, appOrigin) ?? emulatorPlayerOrigin;
}

export function getConsolePlayerUnavailableMessage(systemName) {
  return `The ${systemName} player is not configured for this environment, so games cannot start here.`;
}

/** Validates the narrow message surface exposed by the opaque-origin player frame. */
export function parsePlayerFrameMessage(value, nonce) {
  if (!isRecord(value) || typeof value.type !== "string") return null;
  if (value.type === "frame-ready") return { type: "frame-ready" };
  if (value.nonce !== nonce) return null;

  if (
    value.type === "key-input" &&
    typeof value.code === "string" &&
    /^[A-Z][a-zA-Z0-9]{1,15}$/.test(value.code) &&
    typeof value.pressed === "boolean"
  ) {
    return { type: "key-input", code: value.code, pressed: value.pressed };
  }

  if (value.type === "diagnostic") {
    const allowedCodes = new Set([
      "rom-received",
      "wasm-initialized",
      "rom-loaded",
      "execution-started",
      "operation",
      "core-registry-validated",
      "rom-blob-accepted",
      "core-runtime-ready",
      "runtime-error",
      "runtime-rejection",
      "audio-test-tone",
      "html-audio-test",
    ]);
    if (typeof value.code !== "string" || !allowedCodes.has(value.code)) return null;
    if (value.bytes !== undefined && (!Number.isSafeInteger(value.bytes) || value.bytes < 0 || value.bytes > PLAYER_MAX_ROM_BYTES)) return null;
    const bytes = value.bytes;
    const errorCode = SAFE_ERRORS.has(value.errorCode) ? value.errorCode : undefined;
    const stage = typeof value.stage === "string" && ["validate-launch", "load-runtime-module", "create-audio-and-core", "load-rom-bytes", "restore-initial-saves", "run-first-frame"].includes(value.stage) ? value.stage : undefined;
    const operation = typeof value.operation === "string" && ["frame-load", "frame-ready", "rom-transfer", "launch-validation", "runtime-module", "core-script", "wasm-runtime", "audio-context", "sameboy-runtime", "rom-bytes", "sameboy-pz-load", "sameboy-load-rom", "audio-resume", "initial-battery", "initial-state", "first-frame"].includes(value.operation) ? value.operation : undefined;
    const operationEvent = typeof value.operationEvent === "string" && ["started", "completed", "failed", "pending"].includes(value.operationEvent) ? value.operationEvent : undefined;
    const durationMs = Number.isSafeInteger(value.durationMs) && value.durationMs >= 0 && value.durationMs <= 600_000 ? value.durationMs : undefined;
    const internalError = typeof value.internalError === "string" && ["core-load-failed", "rom-load-failed", "invalid-rom-payload", "wasm-runtime-failed", "sameboy-core-init-failed", "sameboy-rejected-rom", "runtime-module-failed", "audio-context-failed", "audio-resume-rejected", "sameboy-load-failed", "first-frame-failed", "runtime-error"].includes(value.internalError) ? value.internalError : undefined;
    const audioTestEvent = value.code === "audio-test-tone" && ["started", "completed", "no-signal"].includes(value.event) ? value.event : undefined;
    const audioElementEvent = value.code === "html-audio-test" && ["started", "resolved", "rejected", "ended", "timed-out"].includes(value.event) ? value.event : undefined;
    // This diagnostic code is accepted only from the authenticated-origin iframe;
    // older cached player bundles do not include audioPath yet.
    const audioPath = (value.code === "audio-test-tone" || value.code === "html-audio-test") && (value.audioPath === undefined || value.audioPath === "iframe") ? "iframe" : undefined;
    const contextState = ["running", "suspended", "interrupted", "closed", "unavailable"].includes(value.contextState) ? value.contextState : undefined;
    const contextSampleRate = value.contextSampleRate === null || (Number.isSafeInteger(value.contextSampleRate) && value.contextSampleRate >= 8000 && value.contextSampleRate <= 192000) ? value.contextSampleRate : undefined;
    const audioSessionAvailable = typeof value.audioSessionAvailable === "boolean" ? value.audioSessionAvailable : undefined;
    const audioSessionType = typeof value.audioSessionType === "string" && /^[a-z-]{1,32}$/.test(value.audioSessionType) ? value.audioSessionType : undefined;
    const audioSessionState = ["active", "interrupted", "inactive", "unavailable"].includes(value.audioSessionState) ? value.audioSessionState : undefined;
    const rms = typeof value.rms === "number" && Number.isFinite(value.rms) && value.rms >= 0 && value.rms <= 1.5 ? value.rms : undefined;
    const peak = typeof value.peak === "number" && Number.isFinite(value.peak) && value.peak >= 0 && value.peak <= 1.5 ? value.peak : undefined;
    const signalDetected = typeof value.signalDetected === "boolean" ? value.signalDetected : (value.code === "audio-test-tone" && rms !== undefined ? rms > 0.005 : undefined);
    const audioElementErrorName = ["NotAllowedError", "NotSupportedError", "AbortError", "SecurityError", "EncodingError", "MediaError"].includes(value.audioElementErrorName) ? value.audioElementErrorName : undefined;
    const audioElementReadyState = Number.isSafeInteger(value.audioElementReadyState) && value.audioElementReadyState >= 0 && value.audioElementReadyState <= 4 ? value.audioElementReadyState : undefined;
    const audioElementNetworkState = Number.isSafeInteger(value.audioElementNetworkState) && value.audioElementNetworkState >= 0 && value.audioElementNetworkState <= 3 ? value.audioElementNetworkState : undefined;
    const audioElementCurrentTime = typeof value.audioElementCurrentTime === "number" && Number.isFinite(value.audioElementCurrentTime) && value.audioElementCurrentTime >= 0 && value.audioElementCurrentTime <= 10 ? value.audioElementCurrentTime : undefined;
    const audioElementDuration = value.audioElementDuration === null || (typeof value.audioElementDuration === "number" && Number.isFinite(value.audioElementDuration) && value.audioElementDuration >= 0 && value.audioElementDuration <= 10) ? value.audioElementDuration : undefined;
    return {
      type: "diagnostic",
      code: value.code,
      ...(bytes === undefined ? {} : { bytes }),
      ...(errorCode === undefined ? {} : { errorCode }),
      ...(stage === undefined ? {} : { stage }),
      ...(operation === undefined ? {} : { operation }),
      ...(operationEvent === undefined ? {} : { operationEvent }),
      ...(durationMs === undefined ? {} : { durationMs }),
      ...(internalError === undefined ? {} : { internalError }),
      ...(audioTestEvent === undefined ? {} : { audioTestEvent }),
      ...(audioElementEvent === undefined ? {} : { audioElementEvent }),
      ...(audioElementErrorName === undefined ? {} : { audioElementErrorName }),
      ...(audioElementReadyState === undefined ? {} : { audioElementReadyState }),
      ...(audioElementNetworkState === undefined ? {} : { audioElementNetworkState }),
      ...(audioElementCurrentTime === undefined ? {} : { audioElementCurrentTime }),
      ...(audioElementDuration === undefined ? {} : { audioElementDuration }),
      ...(audioPath === undefined ? {} : { audioPath }),
      ...(contextState === undefined ? {} : { contextState }),
      ...(contextSampleRate === undefined ? {} : { contextSampleRate }),
      ...(audioSessionAvailable === undefined ? {} : { audioSessionAvailable }),
      ...(audioSessionType === undefined ? {} : { audioSessionType }),
      ...(audioSessionState === undefined ? {} : { audioSessionState }),
      ...(rms === undefined ? {} : { rms }),
      ...(peak === undefined ? {} : { peak }),
      ...(signalDetected === undefined ? {} : { signalDetected }),
    };
  }

  if (
    value.type === "status" &&
    ["loading", "ready", "error"].includes(value.status)
  ) {
    const progress =
      typeof value.progress === "number" && Number.isFinite(value.progress)
        ? Math.min(1, Math.max(0, value.progress))
        : undefined;
    const errorCode =
      value.status === "error" &&
      typeof value.errorCode === "string" &&
      SAFE_ERRORS.has(value.errorCode)
        ? value.errorCode
        : undefined;
    const stage = typeof value.diagnosticStage === "string" && ["validate-launch", "load-runtime-module", "create-audio-and-core", "load-rom-bytes", "restore-initial-saves", "run-first-frame"].includes(value.diagnosticStage) ? value.diagnosticStage : undefined;
    const internalError = typeof value.internalError === "string" && ["core-load-failed", "rom-load-failed", "invalid-rom-payload", "wasm-runtime-failed", "sameboy-core-init-failed", "sameboy-rejected-rom", "runtime-error"].includes(value.internalError) ? value.internalError : undefined;
    return {
      type: "status",
      status: value.status,
      ...(progress === undefined ? {} : { progress }),
      ...(errorCode ? { errorCode } : {}),
      ...(stage === undefined ? {} : { diagnosticStage: stage }),
      ...(internalError === undefined ? {} : { internalError }),
    };
  }

  if (
    (value.type === "save-state" || value.type === "save-battery") &&
    isBytes(value.payload)
  ) {
    return { type: value.type, payload: value.payload };
  }

  if (
    value.type === "request-load-state" ||
    value.type === "request-load-battery" ||
    value.type === "frame-exit"
  ) {
    return { type: value.type };
  }

  return null;
}

export const PLAYER_MAX_ROM_BYTES = 256 * 1024 * 1024;
export const PLAYER_MAX_SAVE_BYTES = MAX_SAVE_BYTES;
