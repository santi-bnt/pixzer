"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { ConsoleHardware } from "@/features/emulator/console-hardware";
import { PlayerLaunchPanel } from "@/features/emulator/player-launch-panel";
import { ControlSettingsDialog } from "@/features/emulator/control-settings-dialog";
import { defaultGameBoyControlLayout, parseGameBoyControlLayout, type GameBoyControlAdjustment, type GameBoyControlId, type GameBoyControlLayout } from "@/features/emulator/control-layout-preferences.mjs";
import { PlayerInputRouter } from "@/features/emulator/player-input-router.mjs";
import { createIndexedDbOfflineRepository } from "@/features/offline/storage/indexeddb-repository";
import { sha256Blob, verifyBlobSha256 } from "@/features/offline/checksum";
import type {
  SaveArtifactKind,
  SaveVersionRecord,
} from "@/features/offline/contracts";
import {
  PLAYER_MAX_ROM_BYTES,
  PLAYER_MAX_SAVE_BYTES,
  getConsolePlayerUnavailableMessage,
  parsePlayerFrameMessage,
  resolveConsolePlayerOrigin,
} from "@/features/emulator/console-player-protocol.mjs";
import { readExactRomBlob } from "@/features/emulator/rom-stream.mjs";
import { createSaveSlotId } from "@/features/emulator/save-identity.mjs";
import coreRegistry from "@/features/emulator/core-registry.json";
import type { ConsoleId } from "@/features/player/contracts";
import {
  actionForKeyboardCode,
  actionInputIndex,
  controlPreferenceStorageKey,
  controllerPlayerStorageKey,
  gamepadPreferenceStorageKey,
  displayInputValue,
  getConsoleActions,
  getDefaultKeyboardBindings,
  getDefaultGamepadBindings,
  isAllowedKeyCode,
  keyLabel,
  normalizeControllerPlayerIndexes,
  normalizeKeyboardBindings,
  normalizeGamepadBindings,
  normalizePlayerView,
  playerViewStorageKey,
  rebindKeyboardAction,
  subscribeControlPreferences,
} from "@/features/emulator/input-controls.mjs";
import {
  consoleShellColorStorageKey,
  getConsoleShellColors,
  normalizeConsoleShellColor,
} from "@/features/emulator/console-shell-colors.mjs";
import {
  controlLabelPreferenceStorageKey,
  defaultControlLabelMode,
  normalizeControlLabelMode,
  type ControlLabelMode,
} from "@/features/emulator/control-label-preferences.mjs";

const PLAYER_CORE_VERSION = "4.2.3";
const PLAYER_CORES = coreRegistry as Record<
  ConsoleId,
  {
    core: string;
    controlScheme: string;
    displayName: string;
    systemName: string;
  }
>;

type Props = {
  playerOrigin: string;
  sameBoyPlayerOrigin?: string;
  gameId: string;
  userId: string;
  consoleId: ConsoleId;
  title: string;
  fileName: string;
  sizeBytes: number;
  coverImageId: string | null;
  engine?: "emulatorjs" | "sameboy-direct";
  sameBoyDiagnosticsAllowed?: boolean;
};

type LaunchMessage = {
  type: "pixzer-launch";
  nonce: string;
  sourceOrigin: string;
  consoleId: ConsoleId;
  core: string;
  controlScheme: string;
  title: string;
  rom: Blob;
  soundEnabled?: boolean;
  diagnosticsEnabled?: boolean;
  initialState?: Blob;
  initialBattery?: Blob;
};

type PlayerPhase = "idle" | "downloading" | "verifying" | "launching" | "loading" | "ready" | "error";
type SameBoyStartupStage = "iframe-loaded" | "frame-ready" | "rom-sent" | "rom-received" | "wasm-initialized" | "rom-loaded" | "execution-started";
type SameBoyOperationName = "frame-load" | "frame-ready" | "rom-transfer" | "launch-validation" | "runtime-module" | "core-script" | "wasm-runtime" | "audio-context" | "sameboy-runtime" | "rom-bytes" | "sameboy-pz-load" | "sameboy-load-rom" | "audio-resume" | "initial-battery" | "initial-state" | "first-frame";
type SameBoyOperationEvent = "started" | "completed" | "failed" | "pending";
type SameBoyOperationRecord = { operation: SameBoyOperationName; event: SameBoyOperationEvent; elapsedMs: number; durationMs?: number; internalError?: string };
type SameBoyStartupDiagnostic = {
  lastCompletedStage: SameBoyStartupStage | null;
  elapsedMs: number;
  events: SameBoyOperationRecord[];
  failedStage?: string;
  internalError?: string;
};
type SameBoyAudioPath = "main" | "iframe";
type SameBoyAudioMeasurement = {
  path: SameBoyAudioPath;
  contextState: string;
  contextSampleRate: number | null;
  audioSessionAvailable: boolean;
  audioSessionType: string;
  audioSessionState: string;
  rms: number;
  peak: number;
  signalDetected: boolean;
  durationMs: number;
};
type SameBoyAudioComparison = { main: SameBoyAudioMeasurement | null; iframe: SameBoyAudioMeasurement | null };
type SameBoyHtmlAudioPath = "main" | "iframe";
type SameBoyHtmlAudioResult = {
  path: SameBoyHtmlAudioPath;
  playResult: "pending" | "resolved" | "rejected" | "still-pending";
  playbackState: "pending" | "playing" | "ended" | "error" | "stalled";
  errorName: string | null;
  readyState: number;
  networkState: number;
  currentTime: number;
  duration: number | null;
  elapsedMs: number;
  audioSessionAvailable: boolean;
  audioSessionType: string;
  audioSessionState: string;
};
type SameBoyHtmlAudioComparison = { main: SameBoyHtmlAudioResult | null; iframe: SameBoyHtmlAudioResult | null };
type AudioSessionSnapshot = { available: boolean; type: string; state: string };
const SAMEBOY_AUDIO_COMPARISON_KEY = "pixzer-sameboy-audio-ab-v1";
const SAMEBOY_HTML_AUDIO_KEY = "pixzer-sameboy-html-audio-ab-v1";
const HAPTIC_FEEDBACK_KEY = "pixzer-haptic-feedback-v1";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStoredAudioMeasurement(value: unknown, path: SameBoyAudioPath): value is SameBoyAudioMeasurement {
  if (!isRecord(value)) return false;
  return value.path === path &&
    typeof value.contextState === "string" && value.contextState.length <= 24 &&
    (value.contextSampleRate === null || (typeof value.contextSampleRate === "number" && Number.isSafeInteger(value.contextSampleRate) && value.contextSampleRate >= 8000 && value.contextSampleRate <= 192000)) &&
    typeof value.audioSessionAvailable === "boolean" &&
    typeof value.audioSessionType === "string" && value.audioSessionType.length <= 32 &&
    typeof value.audioSessionState === "string" && value.audioSessionState.length <= 24 &&
    typeof value.rms === "number" && Number.isFinite(value.rms) && value.rms >= 0 && value.rms <= 1.5 &&
    typeof value.peak === "number" && Number.isFinite(value.peak) && value.peak >= 0 && value.peak <= 1.5 &&
    typeof value.signalDetected === "boolean" &&
    typeof value.durationMs === "number" && Number.isSafeInteger(value.durationMs) && value.durationMs >= 0 && value.durationMs <= 60_000;
}

function readSameBoyAudioComparison(): SameBoyAudioComparison {
  const empty = { main: null, iframe: null };
  if (typeof window === "undefined") return empty;
  try {
    const parsed: unknown = JSON.parse(window.sessionStorage.getItem(SAMEBOY_AUDIO_COMPARISON_KEY) ?? "null");
    if (!isRecord(parsed)) return empty;
    return {
      main: isStoredAudioMeasurement(parsed.main, "main") ? parsed.main : null,
      iframe: isStoredAudioMeasurement(parsed.iframe, "iframe") ? parsed.iframe : null,
    };
  } catch {
    return empty;
  }
}

function readSameBoyHtmlAudioComparison(): SameBoyHtmlAudioComparison {
  const empty = { main: null, iframe: null };
  if (typeof window === "undefined") return empty;
  try {
    const parsed: unknown = JSON.parse(window.sessionStorage.getItem(SAMEBOY_HTML_AUDIO_KEY) ?? "null");
    if (!isRecord(parsed)) return empty;
    const read = (value: unknown, path: SameBoyHtmlAudioPath): SameBoyHtmlAudioResult | null => {
      if (!isRecord(value) || value.path !== path) return null;
      const playResult = value.playResult === "pending" || value.playResult === "resolved" || value.playResult === "rejected" || value.playResult === "still-pending" ? value.playResult : null;
      const playbackState = value.playbackState === "pending" || value.playbackState === "playing" || value.playbackState === "ended" || value.playbackState === "error" || value.playbackState === "stalled" ? value.playbackState : null;
      if (!playResult || !playbackState) return null;
      if (![0, 1, 2, 3, 4].includes(Number(value.readyState)) || ![0, 1, 2, 3].includes(Number(value.networkState))) return null;
      if (typeof value.currentTime !== "number" || !Number.isFinite(value.currentTime) || value.currentTime < 0 || value.currentTime > 10 || (value.duration !== null && (typeof value.duration !== "number" || !Number.isFinite(value.duration) || value.duration < 0 || value.duration > 10))) return null;
      if (typeof value.elapsedMs !== "number" || !Number.isSafeInteger(value.elapsedMs) || value.elapsedMs < 0 || value.elapsedMs > 60_000 || typeof value.audioSessionAvailable !== "boolean") return null;
      if (typeof value.audioSessionType !== "string" || value.audioSessionType.length > 32 || typeof value.audioSessionState !== "string" || value.audioSessionState.length > 24) return null;
      if (value.errorName !== null && typeof value.errorName !== "string") return null;
      return { path, playResult, playbackState, errorName: value.errorName, readyState: Number(value.readyState), networkState: Number(value.networkState), currentTime: value.currentTime, duration: value.duration, elapsedMs: value.elapsedMs, audioSessionAvailable: value.audioSessionAvailable, audioSessionType: value.audioSessionType, audioSessionState: value.audioSessionState };
    };
    return { main: read(parsed.main, "main"), iframe: read(parsed.iframe, "iframe") };
  } catch {
    return empty;
  }
}

function requestPlaybackAudioSession(): AudioSessionSnapshot {
  let session: unknown;
  try { session = Reflect.get(navigator, "audioSession"); } catch { session = null; }
  if (!isRecord(session)) return { available: false, type: "unavailable", state: "unavailable" };
  try { Reflect.set(session, "type", "playback"); } catch { /* Feature may be read-only or unavailable in this frame. */ }
  const type = Reflect.get(session, "type");
  const state = Reflect.get(session, "state");
  return {
    available: true,
    type: typeof type === "string" && /^[a-z-]{1,32}$/.test(type) ? type : "unavailable",
    state: typeof state === "string" && /^[a-z-]{1,24}$/.test(state) ? state : "unavailable",
  };
}

function readAudioSession(): AudioSessionSnapshot {
  let session: unknown;
  try { session = Reflect.get(navigator, "audioSession"); } catch { session = null; }
  if (!isRecord(session)) return { available: false, type: "unavailable", state: "unavailable" };
  const type = Reflect.get(session, "type");
  const state = Reflect.get(session, "state");
  return {
    available: true,
    type: typeof type === "string" && /^[a-z-]{1,32}$/.test(type) ? type : "unavailable",
    state: typeof state === "string" && /^[a-z-]{1,24}$/.test(state) ? state : "unavailable",
  };
}

function createSameBoyTestWav(): Blob {
  const sampleRate = 48_000;
  const sampleCount = sampleRate;
  const dataBytes = sampleCount * 2;
  const bytes = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(bytes);
  const writeText = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) view.setUint8(offset + index, value.charCodeAt(index));
  };
  writeText(0, "RIFF"); view.setUint32(4, 36 + dataBytes, true); writeText(8, "WAVE");
  writeText(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, 1, true); view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true); writeText(36, "data"); view.setUint32(40, dataBytes, true);
  for (let sample = 0; sample < sampleCount; sample += 1) {
    view.setInt16(44 + sample * 2, Math.round(Math.sin((2 * Math.PI * 440 * sample) / sampleRate) * 0.12 * 32767), true);
  }
  return new Blob([bytes], { type: "audio/wav" });
}

function safeMediaErrorName(error: unknown): string | null {
  const name = error && typeof error === "object" && "name" in error && typeof error.name === "string" ? error.name : null;
  return name && ["NotAllowedError", "NotSupportedError", "AbortError", "SecurityError", "EncodingError"].includes(name) ? name : name ? "MediaError" : null;
}

function createSilentGestureWav(): Blob {
  const sampleRate = 48_000;
  const sampleCount = 4_800;
  const dataBytes = sampleCount * 2;
  const bytes = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(bytes);
  const writeText = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) view.setUint8(offset + index, value.charCodeAt(index));
  };
  writeText(0, "RIFF"); view.setUint32(4, 36 + dataBytes, true); writeText(8, "WAVE");
  writeText(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, 1, true); view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true); writeText(36, "data"); view.setUint32(40, dataBytes, true);
  return new Blob([bytes], { type: "audio/wav" });
}

function prepareSameBoyAudioFromPlayGesture() {
  // Match the proven HTMLAudioElement path without emitting a diagnostic tone.
  try {
    const audioSession = Reflect.get(navigator, "audioSession");
    if (audioSession && typeof audioSession === "object") {
      try { Reflect.set(audioSession, "type", "playback"); } catch { /* Optional Safari API. */ }
    }
    const audio = new Audio();
    const objectUrl = URL.createObjectURL(createSilentGestureWav());
    audio.preload = "auto";
    audio.volume = 1;
    audio.src = objectUrl;
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      URL.revokeObjectURL(objectUrl);
    };
    audio.addEventListener("ended", cleanup, { once: true });
    let playback: Promise<void>;
    try {
      // This runs synchronously in the Play click handler; do not await it.
      playback = audio.play();
    } catch {
      cleanup();
      return;
    }
    void playback.then(() => window.setTimeout(cleanup, 250), cleanup);
    window.setTimeout(cleanup, 1_500);
  } catch {
    // Audio is optional and never delays the authenticated ROM launch.
  }
}
const SAMEBOY_STAGE_LABELS: Record<SameBoyStartupStage, string> = {
  "iframe-loaded": "Carga del iframe",
  "frame-ready": "Recepción del mensaje ready",
  "rom-sent": "Envío de la ROM al iframe",
  "rom-received": "Recepción de la ROM en el iframe",
  "wasm-initialized": "Inicialización de WebAssembly",
  "rom-loaded": "Carga de la ROM en SameBoy",
  "execution-started": "Inicio de ejecución",
};
const SAMEBOY_INTERNAL_STAGE_LABELS: Record<string, string> = {
  "validate-launch": "validación del mensaje de inicio",
  "load-runtime-module": "carga del módulo del emulador",
  "create-audio-and-core": "inicialización de WebAssembly y SameBoy",
  "load-rom-bytes": "lectura de los bytes de ROM recibidos",
  "restore-initial-saves": "restauración de partidas iniciales",
  "run-first-frame": "inicio del primer frame",
  "waiting-for-frame-status": "recepción de respuesta del iframe",
};
const SAMEBOY_OPERATION_LABELS: Record<SameBoyOperationName, string> = {
  "frame-load": "Carga del iframe",
  "frame-ready": "Handshake ready",
  "rom-transfer": "Transferencia de ROM",
  "launch-validation": "Validación del mensaje de inicio",
  "runtime-module": "Importación del módulo SameBoy",
  "core-script": "Carga del script del core",
  "wasm-runtime": "Inicialización del runtime WebAssembly",
  "audio-context": "Creación de AudioContext",
  "sameboy-runtime": "Creación del runtime SameBoy",
  "rom-bytes": "Lectura de bytes de ROM",
  "sameboy-pz-load": "Carga de ROM en el core SameBoy",
  "sameboy-load-rom": "Carga de ROM en SameBoy",
  "audio-resume": "Reanudación de audio",
  "initial-battery": "Restauración de batería inicial",
  "initial-state": "Restauración de estado inicial",
  "first-frame": "Ejecución del primer frame",
};
type PlayerDiagnostic = {
  at: string;
  elapsedMs: number;
  phase: PlayerPhase;
  stage: string;
  appOrigin?: string;
  playerOrigin?: string;
  httpStatus?: number;
  contentLength?: number | null;
  expectedBytes?: number;
  receivedBytes?: number;
  durationMs?: number;
  verified?: boolean;
  sizeVerified?: boolean;
  providerIntegrityVerified?: boolean;
  sha256Computed?: boolean;
  errorCode?: string;
  errorName?: string;
  errorDetail?: string;
};
const PLAYER_DIAGNOSTICS_KEY = "pixzer-player-diagnostics-v1";
const subscribeToClientReadiness = () => () => {};
const getClientReadinessSnapshot = () => true;
const getServerReadinessSnapshot = () => false;
function readControlPreference(key: string): string {
  try { return window.localStorage.getItem(key) ?? ""; } catch { return ""; }
}

function readBooleanPreference(key: string, fallback: boolean): boolean {
  const value = readControlPreference(key);
  return value === "true" ? true : value === "false" ? false : fallback;
}

function bytesForMessage(value: Uint8Array | ArrayBuffer): Uint8Array {
  return value instanceof Uint8Array
    ? value.slice()
    : new Uint8Array(value.slice(0));
}

function toBlob(value: Uint8Array | ArrayBuffer): Blob {
  const bytes = bytesForMessage(value);
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return new Blob([buffer]);
}

function id(): string {
  return globalThis.crypto.randomUUID();
}

function safeError(message: unknown): string {
  if (message === "drive-reauthorization-required")
    return "Google Drive access expired or was revoked. Reconnect the same Google Drive account from My Library, then try Play again. Your stored game was not changed.";
  if (message === "rom-load-failed")
    return "The stored game could not be loaded or its size did not match the library record.";
  if (message === "core-load-failed")
    return "The pinned emulator assets could not be loaded. Check your connection and retry.";
  if (message === "unsupported-browser")
    return "This browser does not provide the APIs needed to start this game.";
  return "The emulator could not start this game. The original Drive file was not changed.";
}

function storedError(error: unknown): string {
  if (error instanceof Error && /quota/i.test(error.message))
    return "Browser storage is full. The game may still play for this session, but this device cannot keep an offline copy or save.";
  return "This device could not keep the offline game/save. You can retry, or continue for this session without persistent local saves.";
}

export function ConsolePlayer({
  playerOrigin: configuredPlayerOrigin,
  sameBoyPlayerOrigin: configuredSameBoyPlayerOrigin,
  gameId,
  userId,
  consoleId,
  title,
  fileName,
  sizeBytes,
  coverImageId,
  engine = "emulatorjs",
  sameBoyDiagnosticsAllowed = false,
}: Props) {
  const router = useRouter();
  const containerRef = useRef<HTMLDivElement>(null);
  const developmentCommitCountRef = useRef(0);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const mainAudioContextRef = useRef<AudioContext | null>(null);
  const returningToLibraryRef = useRef(false);
  const returnToLibraryTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const frameHandshakeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sameBoyDiagnosticStartedAtRef = useRef<number | null>(null);
  const sameBoyPendingOperationsRef = useRef(new Set<SameBoyOperationName>());
  const abortRef = useRef<AbortController | null>(null);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const romShaRef = useRef<string | null>(null);
  const nonceRef = useRef("");
  const launchRef = useRef<LaunchMessage | null>(null);
  const phaseRef = useRef<PlayerPhase>("idle");
  const diagnosticsStartedAtRef = useRef(0);
  const diagnosticsRef = useRef<PlayerDiagnostic[]>([]);
  const progressMilestoneRef = useRef(0);
  const downloadBytesRef = useRef(0);
  const downloadStatusRef = useRef<number | null>(null);
  const coreConfig = PLAYER_CORES[consoleId];
  const directSameBoy = engine === "sameboy-direct" && (consoleId === "gb" || consoleId === "gbc");
  const core = directSameBoy ? "sameboy" : coreConfig.core;
  const controlScheme = coreConfig.controlScheme;
  const [phase, setPhase] = useState<PlayerPhase>("idle");
  const clientReady = useSyncExternalStore(
    subscribeToClientReadiness,
    getClientReadinessSnapshot,
    getServerReadinessSnapshot,
  );
  const [frameNonce, setFrameNonce] = useState("");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [technicalError, setTechnicalError] = useState<string | null>(null);
  const [sameBoyDiagnosticsEnabled, setSameBoyDiagnosticsEnabled] = useState(false);
  const [sameBoyDiagnostic, setSameBoyDiagnostic] = useState<SameBoyStartupDiagnostic | null>(null);
  const [sameBoyAudioComparison, setSameBoyAudioComparison] = useState<SameBoyAudioComparison>(readSameBoyAudioComparison);
  const [sameBoyHtmlAudioComparison, setSameBoyHtmlAudioComparison] = useState<SameBoyHtmlAudioComparison>(readSameBoyHtmlAudioComparison);
  const [sameBoyMainAudioTestPending, setSameBoyMainAudioTestPending] = useState(false);
  const soundPreferenceKey = `pixzer:sound-enabled:${userId}:${consoleId}`;
  const [gameSoundEnabled, setGameSoundEnabled] = useState(() => readBooleanPreference(soundPreferenceKey, true));
  const [hapticFeedbackEnabled, setHapticFeedbackEnabled] = useState(() => readBooleanPreference(HAPTIC_FEEDBACK_KEY, true));
  const hapticFeedbackEnabledRef = useRef(hapticFeedbackEnabled);
  hapticFeedbackEnabledRef.current = hapticFeedbackEnabled;
  const hapticActiveSourcesRef = useRef(new Set<string>());
  const [hapticFeedbackAvailable, setHapticFeedbackAvailable] = useState(() => {
    try { return typeof navigator !== "undefined" && typeof Reflect.get(navigator, "vibrate") === "function"; } catch { return false; }
  });
  const [notice, setNotice] = useState<string | null>(null);
  const [saveBusy, setSaveBusy] = useState(false);
  const [storageOk, setStorageOk] = useState(true);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [keyboardDraft, setKeyboardDraft] = useState<Record<string, string>>({});
  const [gamepadDraft, setGamepadDraft] = useState<Record<string, number>>({});
  const [controlDialogMessage, setControlDialogMessage] = useState<string | null>(null);
  const [pendingControlConflict, setPendingControlConflict] = useState<{ kind: "keyboard" | "gamepad"; action: string; value: string | number; otherAction: string } | null>(null);
  const [soloMenuOpen, setSoloMenuOpen] = useState(false);
  const [gameBoyControlEditorOpen, setGameBoyControlEditorOpen] = useState(false);
  const [gameBoyControlLayoutDraft, setGameBoyControlLayoutDraft] = useState<GameBoyControlLayout>(() => defaultGameBoyControlLayout());
  const gameBoyControlEditorWasPausedRef = useRef(false);
  const [soloTouchControlsOpen, setSoloTouchControlsOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [keyCaptureAction, setKeyCaptureAction] = useState<string | null>(null);
  const [keyConflict, setKeyConflict] = useState<string | null>(null);
  const [touchPrimaryPointer, setTouchPrimaryPointer] = useState(false);
  useEffect(() => () => {
    const context = mainAudioContextRef.current;
    if (context && context.state !== "closed") void context.close().catch(() => {});
  }, []);
  useEffect(() => {
    if (!directSameBoy) return;
    const requested = new URLSearchParams(window.location.search).get("pixzerSameBoyDiag") === "1";
    // The opt-in query is intentionally read after hydration so server HTML stays identical.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (requested && (process.env.NODE_ENV === "development" || sameBoyDiagnosticsAllowed)) setSameBoyDiagnosticsEnabled(true);
  }, [directSameBoy, sameBoyDiagnosticsAllowed]);
  const beginSameBoyDiagnostic = useCallback(() => {
    if (!sameBoyDiagnosticsEnabled) return;
    sameBoyDiagnosticStartedAtRef.current = performance.now();
    sameBoyPendingOperationsRef.current.clear();
    setSameBoyDiagnostic({ lastCompletedStage: null, elapsedMs: 0, events: [] });
  }, [sameBoyDiagnosticsEnabled]);
  const recordSameBoyAudioMeasurement = useCallback((measurement: SameBoyAudioMeasurement) => {
    setSameBoyAudioComparison((previous) => {
      const next = { ...previous, [measurement.path]: measurement };
      try { window.sessionStorage.setItem(SAMEBOY_AUDIO_COMPARISON_KEY, JSON.stringify(next)); } catch { /* Keep the visible result even if storage is unavailable. */ }
      return next;
    });
  }, []);
  const recordSameBoyHtmlAudioResult = useCallback((result: SameBoyHtmlAudioResult) => {
    setSameBoyHtmlAudioComparison((previous) => {
      const next = { ...previous, [result.path]: result };
      try { window.sessionStorage.setItem(SAMEBOY_HTML_AUDIO_KEY, JSON.stringify(next)); } catch { /* Keep the visible result even if storage is unavailable. */ }
      return next;
    });
  }, []);
  const runSameBoyMainHtmlAudioTest = useCallback(() => {
    if (!sameBoyDiagnosticsEnabled) return;
    const startedAt = performance.now();
    const audioSession = readAudioSession();
    const audio = new Audio();
    const objectUrl = URL.createObjectURL(createSameBoyTestWav());
    let playResult: SameBoyHtmlAudioResult["playResult"] = "pending";
    let playbackState: SameBoyHtmlAudioResult["playbackState"] = "pending";
    let errorName: string | null = null;
    const report = () => recordSameBoyHtmlAudioResult({
      path: "main", playResult, playbackState, errorName,
      readyState: audio.readyState, networkState: audio.networkState,
      currentTime: Math.min(10, Math.max(0, Number.isFinite(audio.currentTime) ? audio.currentTime : 0)),
      duration: Number.isFinite(audio.duration) ? Math.min(10, Math.max(0, audio.duration)) : null,
      elapsedMs: Math.max(0, Math.round(performance.now() - startedAt)),
      audioSessionAvailable: audioSession.available, audioSessionType: audioSession.type, audioSessionState: audioSession.state,
    });
    audio.preload = "auto";
    audio.volume = 1;
    audio.src = objectUrl;
    audio.addEventListener("ended", () => { playbackState = "ended"; report(); });
    audio.addEventListener("error", () => { if (playResult === "pending") playResult = "rejected"; playbackState = "error"; errorName = "MediaError"; report(); });
    report();
    let playPromise: Promise<void>;
    try {
      // Invoke play synchronously inside this trusted page gesture.
      playPromise = audio.play();
    } catch (error) {
      playResult = "rejected"; playbackState = "error"; errorName = safeMediaErrorName(error); report();
      URL.revokeObjectURL(objectUrl);
      return;
    }
    void playPromise.then(() => { if (playResult === "pending") { playResult = "resolved"; playbackState = "playing"; report(); } }).catch((error: unknown) => {
      playResult = "rejected"; playbackState = "error"; errorName = safeMediaErrorName(error); report();
    });
    window.setTimeout(() => {
      if (playResult === "pending") { playResult = "still-pending"; playbackState = "stalled"; report(); }
      audio.pause(); audio.removeAttribute("src"); audio.load(); URL.revokeObjectURL(objectUrl);
    }, 4000);
  }, [recordSameBoyHtmlAudioResult, sameBoyDiagnosticsEnabled]);
  const runSameBoyMainAudioTest = useCallback(() => {
    if (!sameBoyDiagnosticsEnabled || sameBoyMainAudioTestPending) return;
    setSameBoyMainAudioTestPending(true);
    const startedAt = performance.now();
    const audioSession = requestPlaybackAudioSession();
    let context = mainAudioContextRef.current;
    let analyser: AnalyserNode | null = null;
    let gain: GainNode | null = null;
    let oscillator: OscillatorNode | null = null;
    let maxRms = 0;
    let maxPeak = 0;
    let finished = false;
    let pollTimer: number | null = null;
    let timeoutTimer: number | null = null;
    const finish = () => {
      if (finished) return;
      finished = true;
      if (pollTimer !== null) window.clearInterval(pollTimer);
      if (timeoutTimer !== null) window.clearTimeout(timeoutTimer);
      try { oscillator?.stop(); } catch { /* The short test tone may already have stopped. */ }
      oscillator?.disconnect();
      gain?.disconnect();
      analyser?.disconnect();
      const measurement: SameBoyAudioMeasurement = {
        path: "main",
        contextState: context?.state ?? "unavailable",
        contextSampleRate: context?.sampleRate ?? null,
        audioSessionAvailable: audioSession.available,
        audioSessionType: audioSession.type,
        audioSessionState: audioSession.state,
        rms: Number(maxRms.toFixed(4)),
        peak: Number(maxPeak.toFixed(4)),
        signalDetected: maxRms > 0.005,
        durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
      };
      recordSameBoyAudioMeasurement(measurement);
      setSameBoyMainAudioTestPending(false);
    };
    try {
      if (!context || context.state === "closed") {
        context = new window.AudioContext();
        mainAudioContextRef.current = context;
      }
      if (context.state !== "running") void context.resume().catch(() => {});
      oscillator = context.createOscillator();
      gain = context.createGain();
      analyser = context.createAnalyser();
      analyser.fftSize = 2048;
      oscillator.frequency.value = 440;
      gain.gain.value = 0.12;
      oscillator.connect(gain);
      gain.connect(analyser);
      analyser.connect(context.destination);
      oscillator.start();
    } catch {
      finish();
      return;
    }
    const samples = new Float32Array(analyser.fftSize);
    pollTimer = window.setInterval(() => {
      analyser?.getFloatTimeDomainData(samples);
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
    timeoutTimer = window.setTimeout(finish, 1700);
  }, [recordSameBoyAudioMeasurement, sameBoyDiagnosticsEnabled, sameBoyMainAudioTestPending]);
  const recordSameBoyStage = useCallback((stage: SameBoyStartupStage) => {
    const startedAt = sameBoyDiagnosticStartedAtRef.current;
    if (!sameBoyDiagnosticsEnabled || startedAt === null) return;
    setSameBoyDiagnostic((previous) => ({
      lastCompletedStage: stage,
      elapsedMs: Math.max(0, Math.round(performance.now() - startedAt)),
      events: previous?.events ?? [],
      ...(previous?.failedStage ? { failedStage: previous.failedStage } : {}),
      ...(previous?.internalError ? { internalError: previous.internalError } : {}),
    }));
  }, [sameBoyDiagnosticsEnabled]);
  const recordSameBoyOperation = useCallback((operation: SameBoyOperationName, event: SameBoyOperationEvent, durationMs?: number, internalError?: string) => {
    const startedAt = sameBoyDiagnosticStartedAtRef.current;
    if (!sameBoyDiagnosticsEnabled || startedAt === null) return;
    if (event === "started") sameBoyPendingOperationsRef.current.add(operation);
    else if (event === "completed" || event === "failed") sameBoyPendingOperationsRef.current.delete(operation);
    const record: SameBoyOperationRecord = {
      operation,
      event,
      elapsedMs: Math.max(0, Math.round(performance.now() - startedAt)),
      ...(durationMs === undefined ? {} : { durationMs }),
      ...(internalError === undefined ? {} : { internalError }),
    };
    setSameBoyDiagnostic((previous) => ({
      lastCompletedStage: previous?.lastCompletedStage ?? null,
      elapsedMs: record.elapsedMs,
      events: [...(previous?.events ?? []), record].slice(-80),
      ...(previous?.failedStage ? { failedStage: previous.failedStage } : {}),
      ...(previous?.internalError ? { internalError: previous.internalError } : {}),
    }));
  }, [sameBoyDiagnosticsEnabled]);
  const failSameBoyDiagnostic = useCallback((failedStage: string, internalError: string) => {
    const startedAt = sameBoyDiagnosticStartedAtRef.current;
    if (!sameBoyDiagnosticsEnabled || startedAt === null) return;
    const elapsedMs = Math.max(0, Math.round(performance.now() - startedAt));
    const pendingEvents = [...sameBoyPendingOperationsRef.current].map((operation): SameBoyOperationRecord => ({
      operation,
      event: "pending",
      elapsedMs,
      internalError,
    }));
    setSameBoyDiagnostic((previous) => ({
      lastCompletedStage: previous?.lastCompletedStage ?? null,
      elapsedMs,
      events: [...(previous?.events ?? []), ...pendingEvents].slice(-80),
      failedStage: SAMEBOY_INTERNAL_STAGE_LABELS[failedStage] ?? failedStage,
      internalError,
    }));
    sameBoyPendingOperationsRef.current.clear();
  }, [sameBoyDiagnosticsEnabled]);
  const keyStorageKey = controlPreferenceStorageKey(userId, consoleId);
  const gamepadStorageKey = gamepadPreferenceStorageKey(userId, consoleId);
  const controllerPlayerKey = controllerPlayerStorageKey(userId, gameId);
  const playerViewKey = playerViewStorageKey(userId, consoleId);
  const shellColorKey = consoleShellColorStorageKey(userId, consoleId);
  const controlLabelKey = controlLabelPreferenceStorageKey(userId, consoleId);
  const skinControlsKey = `pixzer:skin-controls:${userId}:${consoleId}`;
  const gameBoyControlLayoutKey = `pixzer:gameboy-control-layout:${userId}`;
  const storedBindings = useSyncExternalStore(
    subscribeControlPreferences,
    () => readControlPreference(keyStorageKey),
    () => "",
  );
  const storedGamepadBindings = useSyncExternalStore(
    subscribeControlPreferences,
    () => readControlPreference(gamepadStorageKey),
    () => "",
  );
  const storedControllerPlayers = useSyncExternalStore(
    subscribeControlPreferences,
    () => readControlPreference(controllerPlayerKey),
    () => "",
  );
  const storedPlayerView = useSyncExternalStore(
    subscribeControlPreferences,
    () => readControlPreference(playerViewKey),
    () => "",
  );
  const storedShellColor = useSyncExternalStore(
    subscribeControlPreferences,
    () => readControlPreference(shellColorKey),
    () => "",
  );
  const storedControlLabelMode = useSyncExternalStore(
    subscribeControlPreferences,
    () => readControlPreference(controlLabelKey),
    () => "",
  );
  const storedGameBoyControlLayout = useSyncExternalStore(
    subscribeControlPreferences,
    () => readControlPreference(gameBoyControlLayoutKey),
    () => "",
  );
  useEffect(() => {
    const query = window.matchMedia("(hover: none) and (pointer: coarse)");
    const update = () => setTouchPrimaryPointer(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const controlLabelMode = normalizeControlLabelMode(storedControlLabelMode) ?? defaultControlLabelMode(touchPrimaryPointer);
  const gameBoyControlLayout = parseGameBoyControlLayout(storedGameBoyControlLayout) ?? defaultGameBoyControlLayout();
  const playerView = normalizePlayerView(storedPlayerView || "full");
  const isGameBoyFamily = consoleId === "gb" || consoleId === "gbc";
  const gbVisualMode: "modern" | "classic" | "transparent" | "solo" = storedPlayerView === "classic" || storedPlayerView === "realistic" ? "classic" : storedPlayerView === "transparent" ? "transparent" : storedPlayerView === "solo" ? "solo" : "modern";
  const shellColors = getConsoleShellColors(consoleId);
  const shellColor = normalizeConsoleShellColor(consoleId, storedShellColor || shellColors[0]?.id);
  let storedBindingValue: unknown = null;
  try { storedBindingValue = storedBindings ? JSON.parse(storedBindings) : null; } catch { storedBindingValue = null; }
  const keyboardBindings = normalizeKeyboardBindings(consoleId, storedBindingValue);
  let storedGamepadBindingValue: unknown = null;
  try { storedGamepadBindingValue = storedGamepadBindings ? JSON.parse(storedGamepadBindings) : null; } catch { storedGamepadBindingValue = null; }
  const gamepadBindings = normalizeGamepadBindings(consoleId, storedGamepadBindingValue);
  let storedControllerPlayerValue: unknown = null;
  try { storedControllerPlayerValue = storedControllerPlayers ? JSON.parse(storedControllerPlayers) : null; } catch { storedControllerPlayerValue = null; }
  const controllerPlayerIndexes = normalizeControllerPlayerIndexes(storedControllerPlayerValue);
  const controllerPlayerIndexesRef = useRef(controllerPlayerIndexes);
  const keyboardBindingsRef = useRef(keyboardBindings);
  const inputRouterRef = useRef(new PlayerInputRouter());
  const gamepadBindingsRef = useRef(gamepadBindings);
  const keyboardDraftRef = useRef(keyboardDraft);
  const gamepadDraftRef = useRef(gamepadDraft);
  const activeGamepadSourcesRef = useRef(new Set<string>());
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  const modalWasPausedRef = useRef(false);
  const [visualPressedActions, setVisualPressedActions] = useState<ReadonlySet<string>>(new Set());
  const keyCaptureActionRef = useRef(keyCaptureAction);
  const playerOrigin = resolveConsolePlayerOrigin(
    consoleId,
    engine,
    configuredPlayerOrigin,
    configuredSameBoyPlayerOrigin ?? "",
    typeof window === "undefined" ? "" : window.location.origin,
  ) ?? "";
  // Keep the logical action list referentially stable. It is captured by the
  // keyboard binding callbacks; rebuilding it on every pressed-state render
  // used to tear down the keyboard effect, whose cleanup released every held
  // input immediately after keydown/pointerdown.
  const controlActions = useMemo(() => getConsoleActions(consoleId), [consoleId]);
  useEffect(() => { keyboardBindingsRef.current = keyboardBindings; }, [keyboardBindings]);
  useEffect(() => { gamepadBindingsRef.current = gamepadBindings; }, [gamepadBindings]);
  useEffect(() => { keyboardDraftRef.current = keyboardDraft; }, [keyboardDraft]);
  useEffect(() => { gamepadDraftRef.current = gamepadDraft; }, [gamepadDraft]);
  useEffect(() => { controllerPlayerIndexesRef.current = controllerPlayerIndexes; }, [controllerPlayerIndexes]);
  useEffect(() => { keyCaptureActionRef.current = keyCaptureAction; }, [keyCaptureAction]);
  useEffect(() => {
    const updateFullscreen = () => setIsFullscreen(document.fullscreenElement === containerRef.current);
    document.addEventListener("fullscreenchange", updateFullscreen);
    return () => document.removeEventListener("fullscreenchange", updateFullscreen);
  }, []);
  useEffect(() => {
    if (process.env.NODE_ENV === "development" && containerRef.current) {
      developmentCommitCountRef.current += 1;
      containerRef.current.dataset.playerRenderCount = String(developmentCommitCountRef.current);
    }
  });
  useEffect(() => {
    if (phase === "ready" && !controlsOpen) containerRef.current?.focus({ preventScroll: true });
  }, [controlsOpen, phase]);
  const postToFrame = useCallback(
    (message: Record<string, unknown>) => {
      if (playerOrigin)
        frameRef.current?.contentWindow?.postMessage(
          { ...message, nonce: nonceRef.current },
          playerOrigin,
        );
    },
    [playerOrigin],
  );

  const sendInput = useCallback((inputIndex: number, inputValue: number) => {
    if (phaseRef.current !== "ready" || !Number.isInteger(inputValue)) return;
    postToFrame({
      type: "pixzer-input",
      inputIndex,
      inputValue,
      playerIndexes: consoleId === "n64" ? controllerPlayerIndexesRef.current : [0],
    });
  }, [consoleId, postToFrame]);

  const updateControllerPlayer = useCallback((playerIndex: number, checked: boolean) => {
    const next = normalizeControllerPlayerIndexes(
      checked
        ? [...controllerPlayerIndexes, playerIndex]
        : controllerPlayerIndexes.filter((index) => index !== playerIndex),
    );
    if (!checked && controllerPlayerIndexes.length === 1) {
      setKeyConflict("At least one N64 controller port must remain selected.");
      return;
    }
    try {
      window.localStorage.setItem(controllerPlayerKey, JSON.stringify(next));
      window.dispatchEvent(new Event("pixzer-control-preferences"));
      setKeyConflict(null);
    } catch {
      setKeyConflict("This browser could not save the controller port preference locally.");
    }
  }, [controllerPlayerIndexes, controllerPlayerKey]);

  const sendCoreAction = useCallback((action: string, pressed: boolean) => {
    const inputIndex = actionInputIndex(consoleId, action);
    if (inputIndex === null) return;
    sendInput(inputIndex, displayInputValue(inputIndex, pressed));
  }, [consoleId, sendInput]);

  const updateInputSource = useCallback((source: string, actions: readonly string[]) => {
    if (gameBoyControlEditorOpen) return;
    const router = inputRouterRef.current;
    const transitions = router.setSourceActions(source, actions);
    if (actions.length === 0) hapticActiveSourcesRef.current.delete(source);
    if (transitions.length === 0) return;
    const virtualInput = source.startsWith("pointer:") || source.startsWith("touch:dpad:") || source.startsWith("assistive:");
    const newlyPressed = virtualInput && transitions.some((transition) => transition.pressed) && !hapticActiveSourcesRef.current.has(source);
    if (virtualInput && transitions.some((transition) => transition.pressed)) hapticActiveSourcesRef.current.add(source);
    if (newlyPressed && hapticFeedbackEnabledRef.current) {
      try {
        const vibrate = Reflect.get(navigator, "vibrate");
        if (typeof vibrate === "function") {
          const accepted = Reflect.apply(vibrate, navigator, [12]);
          setHapticFeedbackAvailable(accepted === true);
        } else {
          setHapticFeedbackAvailable(false);
        }
      } catch {
        setHapticFeedbackAvailable(false);
      }
    }
    for (const transition of transitions) sendCoreAction(transition.action, transition.pressed);
    setVisualPressedActions(router.pressedActions());
  }, [gameBoyControlEditorOpen, sendCoreAction]);

  const releaseAllInputs = useCallback(() => {
    const transitions = inputRouterRef.current.clear();
    activeGamepadSourcesRef.current.clear();
    hapticActiveSourcesRef.current.clear();
    if (transitions.length === 0) return;
    for (const transition of transitions) sendCoreAction(transition.action, false);
    setVisualPressedActions(inputRouterRef.current.pressedActions());
  }, [sendCoreAction]);

  const sendAction = useCallback((action: string, pressed: boolean, source = `direct:${action}`) => {
    updateInputSource(source, pressed ? [action] : []);
  }, [updateInputSource]);

  const closeControlSettings = useCallback((save: boolean) => {
    if (save) {
      try {
        window.localStorage.setItem(keyStorageKey, JSON.stringify(keyboardDraftRef.current));
        window.localStorage.setItem(gamepadStorageKey, JSON.stringify(gamepadDraftRef.current));
        window.dispatchEvent(new Event("pixzer-control-preferences"));
        keyboardBindingsRef.current = normalizeKeyboardBindings(consoleId, keyboardDraftRef.current);
        gamepadBindingsRef.current = normalizeGamepadBindings(consoleId, gamepadDraftRef.current);
      } catch {
        setControlDialogMessage("Could not save the control mappings on this device. The game remains paused.");
        return;
      }
    }
    setKeyCaptureAction(null);
    setPendingControlConflict(null);
    setControlDialogMessage(null);
    setControlsOpen(false);
    if (!modalWasPausedRef.current) {
      postToFrame({ type: "pixzer-command", command: "resume" });
      pausedRef.current = false;
      setPaused(false);
    }
    window.requestAnimationFrame(() => containerRef.current?.focus({ preventScroll: true }));
  }, [consoleId, gamepadStorageKey, keyStorageKey, postToFrame]);

  const openControlSettings = useCallback(() => {
    if (controlsOpen) return;
    releaseAllInputs();
    frameRef.current?.blur();
    keyboardDraftRef.current = { ...keyboardBindingsRef.current };
    gamepadDraftRef.current = { ...gamepadBindingsRef.current };
    setKeyboardDraft(keyboardDraftRef.current);
    setGamepadDraft(gamepadDraftRef.current);
    setControlDialogMessage(null);
    setPendingControlConflict(null);
    setKeyCaptureAction(null);
    modalWasPausedRef.current = pausedRef.current;
    if (!pausedRef.current) {
      postToFrame({ type: "pixzer-command", command: "pause" });
      pausedRef.current = true;
      setPaused(true);
    }
    setControlsOpen(true);
  }, [controlsOpen, postToFrame, releaseAllInputs]);

  const updateGamepadDraft = useCallback((action: string, value: number) => {
    const otherAction = Object.entries(gamepadDraftRef.current).find(([name, current]) => name !== action && current === value)?.[0];
    if (otherAction) {
      setPendingControlConflict({ kind: "gamepad", action, value, otherAction });
      setControlDialogMessage(`${value} is already assigned to ${controlActions.find((entry) => entry.id === otherAction)?.label ?? otherAction}. Swap assignments to keep both actions mapped.`);
      return;
    }
    const next = { ...gamepadDraftRef.current, [action]: value };
    gamepadDraftRef.current = next;
    setGamepadDraft(next);
    setPendingControlConflict(null);
    setControlDialogMessage(null);
  }, [controlActions]);

  const resolveControlConflict = useCallback(() => {
    const conflict = pendingControlConflict;
    if (!conflict) return;
    if (conflict.kind === "keyboard" && typeof conflict.value === "string") {
      const previous = keyboardDraftRef.current[conflict.action];
      const next = { ...keyboardDraftRef.current, [conflict.action]: conflict.value, [conflict.otherAction]: previous };
      keyboardDraftRef.current = next;
      setKeyboardDraft(next);
    } else if (conflict.kind === "gamepad" && typeof conflict.value === "number") {
      const previous = gamepadDraftRef.current[conflict.action];
      const next = { ...gamepadDraftRef.current, [conflict.action]: conflict.value, [conflict.otherAction]: previous };
      gamepadDraftRef.current = next;
      setGamepadDraft(next);
    }
    setPendingControlConflict(null);
    setControlDialogMessage(null);
  }, [pendingControlConflict]);

  const restoreControlDefaults = useCallback(() => {
    const keyboard = getDefaultKeyboardBindings(consoleId);
    const gamepad = getDefaultGamepadBindings(consoleId);
    keyboardDraftRef.current = keyboard;
    gamepadDraftRef.current = gamepad;
    setKeyboardDraft(keyboard);
    setGamepadDraft(gamepad);
    setPendingControlConflict(null);
    setControlDialogMessage(null);
    setKeyCaptureAction(null);
  }, [consoleId]);

  const assignKeyboardBinding = useCallback((action: string, code: string) => {
    const result = rebindKeyboardAction(consoleId, keyboardDraftRef.current, action, code);
    if (!result.ok) {
      if (result.reason === "conflict" && result.conflict) {
        setControlDialogMessage(`${keyLabel(code)} is already assigned to ${controlActions.find((entry) => entry.id === result.conflict)?.label ?? result.conflict}. Swap assignments to keep both actions mapped.`);
        setPendingControlConflict({ kind: "keyboard", action, value: code, otherAction: result.conflict });
      } else setControlDialogMessage("That key cannot be used for a game control.");
      setKeyCaptureAction(null);
      return;
    }
    keyboardDraftRef.current = result.bindings;
    setKeyboardDraft(result.bindings);
    setControlDialogMessage(null);
    setPendingControlConflict(null);
    setKeyCaptureAction(null);
  }, [consoleId, controlActions]);

  useEffect(() => {
    if (consoleId !== "gb" || phase !== "ready" || typeof navigator.getGamepads !== "function") return;
    let frame = 0;
    let active = true;
    const poll = () => {
      if (!active) return;
      const seenSources = new Set<string>();
      for (const gamepad of navigator.getGamepads()) {
        if (!gamepad?.connected) continue;
        for (const [action, index] of Object.entries(gamepadBindingsRef.current)) {
          const source = `gamepad:${gamepad.index}:button:${index}`;
          const down = !controlsOpen && Boolean(gamepad.buttons[index]?.pressed || (gamepad.buttons[index]?.value ?? 0) > 0.55);
          updateInputSource(source, down ? [action] : []);
          seenSources.add(source);
        }
        const horizontal = gamepad.axes[0] ?? 0;
        const vertical = gamepad.axes[1] ?? 0;
        for (const [axis, value, negative, positive] of [["x", horizontal, "left", "right"], ["y", vertical, "up", "down"]] as const) {
          const source = `gamepad:${gamepad.index}:axis:${axis}`;
          const action = !controlsOpen && Math.abs(value) > 0.55 ? value < 0 ? negative : positive : null;
          updateInputSource(source, action ? [action] : []);
          seenSources.add(source);
        }
      }
      for (const source of activeGamepadSourcesRef.current) if (!seenSources.has(source)) updateInputSource(source, []);
      activeGamepadSourcesRef.current = seenSources;
      frame = window.requestAnimationFrame(poll);
    };
    frame = window.requestAnimationFrame(poll);
    return () => {
      active = false;
      window.cancelAnimationFrame(frame);
      for (const source of activeGamepadSourcesRef.current) updateInputSource(source, []);
      activeGamepadSourcesRef.current.clear();
    };
  }, [consoleId, controlsOpen, phase, updateInputSource]);

  const handleKey = useCallback((code: string, pressed: boolean) => {
    const captureAction = keyCaptureActionRef.current;
    if (captureAction) {
      if (pressed && isAllowedKeyCode(code)) assignKeyboardBinding(captureAction, code);
      return;
    }
    if (phaseRef.current !== "ready") return;
    const action = actionForKeyboardCode(consoleId, keyboardBindingsRef.current, code);
    if (pressed && action && !controlsOpen) updateInputSource(`keyboard:${code}`, [action]);
    else updateInputSource(`keyboard:${code}`, []);
  }, [assignKeyboardBinding, consoleId, controlsOpen, updateInputSource]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target;
      const editing = target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
      if (editing && !keyCaptureAction) return;
      if (keyCaptureAction) {
        if (event.code === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          setKeyCaptureAction(null);
          setControlDialogMessage(null);
          return;
        }
        event.preventDefault();
        event.stopPropagation();
      } else if (controlsOpen && event.code === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeControlSettings(false);
        return;
      } else if (controlsOpen) {
        return;
      } else if (phaseRef.current === "ready" && actionForKeyboardCode(consoleId, keyboardBindingsRef.current, event.code)) {
        event.preventDefault();
      }
      handleKey(event.code, true);
    }
    function onKeyUp(event: KeyboardEvent) {
      if (keyCaptureActionRef.current || controlsOpen) { event.preventDefault(); event.stopPropagation(); return; }
      handleKey(event.code, false);
    }
    function releaseHeld() { releaseAllInputs(); }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", releaseHeld);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", releaseHeld);
      releaseHeld();
    };
  }, [closeControlSettings, consoleId, controlsOpen, handleKey, keyCaptureAction, releaseAllInputs]);

  function sendCommand(command: "pause" | "resume" | "restart" | "save" | "load" | "settings") {
    postToFrame({ type: "pixzer-command", command });
  }

  const recordDiagnostic = useCallback(
    (stage: string, details: Omit<PlayerDiagnostic, "at" | "elapsedMs" | "phase" | "stage"> = {}) => {
      if (process.env.NODE_ENV !== "development" || typeof window === "undefined") return;
      const event: PlayerDiagnostic = {
        at: new Date().toISOString(),
        elapsedMs: Math.max(0, Math.round(performance.now() - diagnosticsStartedAtRef.current)),
        phase: phaseRef.current,
        stage,
        ...details,
      };
      diagnosticsRef.current = [...diagnosticsRef.current, event].slice(-100);
      try {
        window.sessionStorage.setItem(PLAYER_DIAGNOSTICS_KEY, JSON.stringify(diagnosticsRef.current));
      } catch {
        // Best-effort diagnostics contain no credentials or ROM data.
      }
      console.info("[pixzer-player-diagnostic]", JSON.stringify(event));
    },
    [],
  );

  const transitionPhase = useCallback(
    (next: PlayerPhase, stage: string, details: Omit<PlayerDiagnostic, "at" | "elapsedMs" | "phase" | "stage"> = {}) => {
      phaseRef.current = next;
      setPhase(next);
      recordDiagnostic(stage, details);
    },
    [recordDiagnostic],
  );

  useEffect(() => {
    if (process.env.NODE_ENV !== "development") return;
    diagnosticsStartedAtRef.current = performance.now();
    try {
      const previous = JSON.parse(window.sessionStorage.getItem(PLAYER_DIAGNOSTICS_KEY) ?? "[]");
      diagnosticsRef.current = Array.isArray(previous) ? previous.slice(-100) : [];
    } catch {
      diagnosticsRef.current = [];
    }
    recordDiagnostic("player-mounted", {
      appOrigin: window.location.origin,
      playerOrigin,
    });
  }, [playerOrigin, recordDiagnostic]);

  useEffect(() => {
    const timeout = phase === "launching" ? 20_000 : phase === "loading" ? 90_000 : 0;
    if (!timeout || process.env.NODE_ENV !== "development") return;
    const timer = window.setTimeout(() => recordDiagnostic("stage-still-pending", { durationMs: timeout }), timeout);
    return () => window.clearTimeout(timer);
  }, [phase, recordDiagnostic]);

  const [repository] = useState(() => createIndexedDbOfflineRepository());

  const saveLocal = useCallback(
    (kind: SaveArtifactKind, raw: Uint8Array | ArrayBuffer) => {
      const payload = toBlob(raw);
      if (
        payload.size <= 0 ||
        payload.size > PLAYER_MAX_SAVE_BYTES ||
        !romShaRef.current
      )
        return;
      saveQueueRef.current = saveQueueRef.current
        .then(async () => {
          setSaveBusy(true);
          const romSha256 = romShaRef.current;
          if (!romSha256) throw new Error("rom-hash-unavailable");
          const repo = repository;
          const scope = { userId };
          const slotId = createSaveSlotId(
            consoleId,
            core,
            PLAYER_CORE_VERSION,
            romSha256,
          );
          const previousHead = await repo.getSaveHead(
            scope,
            gameId,
            kind,
            slotId,
          );
          const previous: SaveVersionRecord | null = previousHead
            ? await repo.getSaveVersion(scope, previousHead.versionId)
            : null;
          if (
            previous &&
            (previous.romSha256 !== romSha256 ||
              previous.emulator.coreId !== core)
          ) {
            throw new Error("save-compatibility-mismatch");
          }
          const payloadSha256 = await sha256Blob(payload);
          const now = Date.now();
          const versionId = id();
          const deviceKey = "pixzer-local-device-id-v1";
          let deviceId = "";
          try {
            deviceId = localStorage.getItem(deviceKey) ?? "";
            if (!deviceId) {
              deviceId = id();
              localStorage.setItem(deviceKey, deviceId);
            }
          } catch {
            deviceId = id();
          }
          const configurationSha256 = await sha256Blob(
            new Blob([
              JSON.stringify({
                consoleId,
                core,
                version: PLAYER_CORE_VERSION,
                controlScheme,
                screens: consoleId === "nds" ? "stacked" : "single",
              }),
            ]),
          );
          const version: SaveVersionRecord = {
            userId,
            gameId,
            romSha256,
            versionId,
            parentRevision: previous?.cloudRevision ?? null,
            cloudRevision: null,
            kind,
            slotId,
            payload,
            payloadSha256,
            sizeBytes: payload.size,
            emulator: {
              emulatorId: "emulatorjs",
              emulatorVersion: PLAYER_CORE_VERSION,
              coreId: core,
              coreVersion: PLAYER_CORE_VERSION,
              configurationSha256,
            },
            deviceId,
            localRevision: (previous?.localRevision ?? 0) + 1,
            status: "pending",
            createdAt: now,
          };
          const operation = {
            userId,
            operationId: id(),
            idempotencyKey: id(),
            versionId,
            gameId,
            expectedParentRevision: version.parentRevision,
            status: "pending" as const,
            attempts: 0,
            nextAttemptAt: 0,
            lastErrorCode: null,
            createdAt: now,
          };
          await repo.writeLocalSave(scope, version, operation);
          setStorageOk(true);
          setNotice(
            kind === "state"
              ? "Save state saved on this device."
              : "Battery save saved on this device.",
          );
        })
        .catch((caught: unknown) => {
          const errorCode = caught && typeof caught === "object" && "code" in caught && typeof caught.code === "string"
            ? caught.code
            : caught instanceof Error ? caught.name : "unknown";
          const cause = caught instanceof Error && caught.cause instanceof Error ? caught.cause : caught;
          const errorName = cause instanceof Error ? cause.name : "unknown";
          const errorDetail = cause instanceof Error ? cause.message.slice(0, 120) : "unknown";
          recordDiagnostic("local-save-failed", { errorCode, errorName, errorDetail });
          setStorageOk(false);
          setNotice(
            caught instanceof Error &&
              caught.message === "save-compatibility-mismatch"
              ? "An older local save belongs to different game bytes or an incompatible core, so it was kept untouched."
              : storedError(caught),
          );
        })
        .finally(() => setSaveBusy(false));
    },
    [consoleId, controlScheme, core, gameId, recordDiagnostic, repository, userId],
  );

  const loadLocalSave = useCallback(
    async (kind: SaveArtifactKind): Promise<Blob | null> => {
      const repo = repository;
      const romSha = romShaRef.current;
      if (!repo || !romSha) return null;
      const head = await repo.getSaveHead(
        { userId },
        gameId,
        kind,
        createSaveSlotId(consoleId, core, PLAYER_CORE_VERSION, romSha),
      );
      const version = head
        ? await repo.getSaveVersion({ userId }, head.versionId)
        : null;
      if (
        !version ||
        version.romSha256 !== romSha ||
        version.emulator.coreId !== core ||
        version.emulator.coreVersion !== PLAYER_CORE_VERSION
      )
        return null;
      if (
        version.payload.size !== version.sizeBytes ||
        !(await verifyBlobSha256(version.payload, version.payloadSha256))
      )
        return null;
      return version.payload;
    },
    [consoleId, core, gameId, repository, userId],
  );

  useEffect(() => {
    function onMessage(event: MessageEvent<unknown>) {
      const frameWindow = frameRef.current?.contentWindow;
      if (
        !frameWindow ||
        event.source !== frameWindow ||
        event.origin !== playerOrigin
      )
        return;
      const message = parsePlayerFrameMessage(event.data, nonceRef.current);
      if (!message) return;
      if (message.type === "frame-ready") {
        recordSameBoyStage("frame-ready");
        recordSameBoyOperation("frame-ready", "completed");
        recordDiagnostic("iframe-handshake-received");
        return;
      }
      if (message.type === "key-input") {
        handleKey(message.code, message.pressed);
        return;
      }
      if (message.type === "diagnostic") {
        if (message.code === "html-audio-test" && message.audioPath === "iframe" && message.audioElementEvent) {
          const event = message.audioElementEvent;
          recordSameBoyHtmlAudioResult({
            path: "iframe",
            playResult: event === "resolved" || event === "ended" ? "resolved" : event === "rejected" ? "rejected" : event === "timed-out" ? "still-pending" : "pending",
            playbackState: event === "resolved" ? "playing" : event === "ended" ? "ended" : event === "rejected" ? "error" : event === "timed-out" ? "stalled" : "pending",
            errorName: message.audioElementErrorName ?? null,
            readyState: message.audioElementReadyState ?? 0,
            networkState: message.audioElementNetworkState ?? 0,
            currentTime: message.audioElementCurrentTime ?? 0,
            duration: message.audioElementDuration ?? null,
            elapsedMs: message.durationMs ?? 0,
            audioSessionAvailable: message.audioSessionAvailable ?? false,
            audioSessionType: message.audioSessionType ?? "unavailable",
            audioSessionState: message.audioSessionState ?? "unavailable",
          });
        }
        if (
          message.code === "audio-test-tone" &&
          message.audioPath === "iframe" &&
          (message.audioTestEvent === "completed" || message.audioTestEvent === "no-signal")
        ) {
          recordSameBoyAudioMeasurement({
            path: "iframe",
            contextState: message.contextState ?? "unavailable",
            contextSampleRate: message.contextSampleRate ?? null,
            audioSessionAvailable: message.audioSessionAvailable ?? false,
            audioSessionType: message.audioSessionType ?? "unavailable",
            audioSessionState: message.audioSessionState ?? "unavailable",
            rms: message.rms ?? 0,
            peak: message.peak ?? 0,
            signalDetected: message.signalDetected ?? false,
            durationMs: message.durationMs ?? 0,
          });
        }
        if (message.code === "operation" && message.operation && message.operationEvent) {
          recordSameBoyOperation(message.operation, message.operationEvent, message.durationMs, message.internalError);
        }
        if (message.code === "rom-received" || message.code === "wasm-initialized" || message.code === "rom-loaded" || message.code === "execution-started") recordSameBoyStage(message.code);
        recordDiagnostic(message.code, {
          ...(message.bytes === undefined ? {} : { receivedBytes: message.bytes }),
          ...(message.errorCode === undefined ? {} : { errorCode: message.errorCode }),
        });
        return;
      }
      if (message.type === "status") {
        if (
          message.status !== "loading" &&
          frameHandshakeTimeoutRef.current !== null
        ) {
          clearTimeout(frameHandshakeTimeoutRef.current);
          frameHandshakeTimeoutRef.current = null;
        }
        if (message.status === "ready") {
          recordSameBoyStage("execution-started");
          transitionPhase("ready", "core-game-started");
          setError(null);
          setTechnicalError(null);
        } else if (message.status === "loading") {
          transitionPhase("loading", "iframe-core-loading");
        } else {
          if (message.diagnosticStage && message.internalError) {
            failSameBoyDiagnostic(message.diagnosticStage, message.internalError);
          }
          transitionPhase("error", "iframe-reported-error", {
            errorCode: message.errorCode ?? "emulator-failed",
          });
          setError(safeError(message.errorCode));
          setTechnicalError(`Player frame status: ${message.errorCode ?? "emulator-failed"}.`);
        }
      } else if (message.type === "save-state") {
        saveLocal("state", message.payload);
      } else if (message.type === "save-battery") {
        saveLocal("battery", message.payload);
      } else if (
        message.type === "request-load-state" ||
        message.type === "request-load-battery"
      ) {
        const kind =
          message.type === "request-load-state" ? "state" : "battery";
        void loadLocalSave(kind)
          .then(async (payload) => {
            if (!payload) {
              setNotice(
                "No compatible local save exists for this exact game and emulator core.",
              );
              return;
            }
            const value = new Uint8Array(await payload.arrayBuffer());
            postToFrame({
              type:
                kind === "state" ? "pixzer-load-state" : "pixzer-load-battery",
              payload: value,
            });
            setNotice(`Local ${kind} save loaded.`);
          })
          .catch((caught: unknown) => setNotice(storedError(caught)));
      } else if (message.type === "frame-exit") {
        if (returningToLibraryRef.current) {
          returningToLibraryRef.current = false;
          if (returnToLibraryTimeoutRef.current !== null) {
            clearTimeout(returnToLibraryTimeoutRef.current);
            returnToLibraryTimeoutRef.current = null;
          }
          const saveQueue = saveQueueRef.current;
          void saveQueue.then(() => router.push("/library"), () => router.push("/library"));
          return;
        }
        transitionPhase("idle", "iframe-exited");
        setNotice("Player closed. Local saves remain on this device.");
      }
    }
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      if (frameHandshakeTimeoutRef.current !== null) {
        clearTimeout(frameHandshakeTimeoutRef.current);
        frameHandshakeTimeoutRef.current = null;
      }
    };
  }, [failSameBoyDiagnostic, handleKey, loadLocalSave, playerOrigin, postToFrame, recordDiagnostic, recordSameBoyAudioMeasurement, recordSameBoyHtmlAudioResult, recordSameBoyOperation, recordSameBoyStage, router, saveLocal, transitionPhase]);

  useEffect(
    () => () => {
      abortRef.current?.abort();
      if (returnToLibraryTimeoutRef.current !== null) clearTimeout(returnToLibraryTimeoutRef.current);
      repository.close();
    },
    [repository],
  );

  async function startGame() {
    if (phase === "downloading" || phase === "verifying" || phase === "launching" || phase === "loading")
      return;
    if (!playerOrigin) {
      transitionPhase("error", "launch-rejected-player-origin");
      setError(getConsolePlayerUnavailableMessage(coreConfig.systemName));
      const missingOrigin = directSameBoy
        ? "PIXZER_SAMEBOY_PLAYER_ORIGIN or PIXZER_EMULATOR_PLAYER_ORIGIN"
        : "PIXZER_EMULATOR_PLAYER_ORIGIN";
      setTechnicalError(`${missingOrigin} is empty or invalid. No ROM download was requested.`);
      return;
    }
    if (
      !Number.isSafeInteger(sizeBytes) ||
      sizeBytes <= 0 ||
      sizeBytes > PLAYER_MAX_ROM_BYTES
    ) {
      transitionPhase("error", "launch-rejected-rom-size", { expectedBytes: sizeBytes });
      setError("This game is larger than the browser player limit of 256 MiB.");
      setTechnicalError(`Recorded size: ${sizeBytes} bytes; allowed maximum: ${PLAYER_MAX_ROM_BYTES} bytes.`);
      return;
    }
    if (directSameBoy) prepareSameBoyAudioFromPlayGesture();
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setError(null);
    setTechnicalError(null);
    setNotice(null);
    setProgress(0);
    diagnosticsStartedAtRef.current = performance.now();
    progressMilestoneRef.current = 0;
    downloadBytesRef.current = 0;
    downloadStatusRef.current = null;
    transitionPhase("downloading", "authenticated-download-start", { expectedBytes: sizeBytes });
    try {
      const downloadStartedAt = performance.now();
      const response = await fetch(
        `/api/games/${encodeURIComponent(gameId)}/download`,
        {
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        },
      );
      const declaredLength = response.headers.get("content-length");
      downloadStatusRef.current = response.status;
      recordDiagnostic("authenticated-download-response", {
        httpStatus: response.status,
        contentLength: declaredLength !== null && /^\d+$/.test(declaredLength) ? Number(declaredLength) : null,
        expectedBytes: sizeBytes,
        durationMs: Math.round(performance.now() - downloadStartedAt),
      });
      if (!response.ok) {
        if (response.status === 409) {
          const result: unknown = await response.json().catch(() => null);
          if (result && typeof result === "object" &&
              "error" in result && result.error === "drive-reauthorization-required") {
            throw new Error("drive-reauthorization-required");
          }
        }
        throw new Error("rom-load-failed");
      }
      if (!response.body) throw new Error("rom-load-failed");
      const rom = await readExactRomBlob(
        response,
        sizeBytes,
        PLAYER_MAX_ROM_BYTES,
        (value, receivedBytes) => {
          setProgress(value);
          downloadBytesRef.current = receivedBytes;
          const milestone = Math.floor(value * 4);
          if (milestone > progressMilestoneRef.current && milestone < 4) {
            progressMilestoneRef.current = milestone;
            recordDiagnostic("authenticated-download-progress", {
              receivedBytes,
              expectedBytes: sizeBytes,
            });
          }
        },
      );
      recordDiagnostic("authenticated-download-complete", {
        receivedBytes: rom.size,
        expectedBytes: sizeBytes,
        durationMs: Math.round(performance.now() - downloadStartedAt),
        sizeVerified: true,
        // For Google Drive this point is reached only after the authenticated
        // server stream's size and provider MD5 checks both finish cleanly.
        providerIntegrityVerified: true,
      });
      transitionPhase("verifying", "download-integrity-confirmed", {
        receivedBytes: rom.size,
        expectedBytes: sizeBytes,
        sizeVerified: true,
        providerIntegrityVerified: true,
      });
      const hashStartedAt = performance.now();
      const romSha256 = await sha256Blob(rom);
      romShaRef.current = romSha256;
      recordDiagnostic("rom-sha256-computed", {
        receivedBytes: rom.size,
        durationMs: Math.round(performance.now() - hashStartedAt),
        sha256Computed: true,
      });
      setProgress(1);

      let initialState: Blob | null = null;
      let initialBattery: Blob | null = null;
      const repo = repository;
      try {
        const timestamp = Date.now();
        const gameRecord = {
            userId,
            gameId,
            title,
            fileName,
            consoleId,
            romSha256,
            sizeBytes,
            rom,
            cachedAt: timestamp,
            verifiedAt: timestamp,
          };
        await repo.putVerifiedGame({ userId }, gameRecord);
        initialState = await loadLocalSave("state");
        initialBattery = await loadLocalSave("battery");
        setStorageOk(true);
        recordDiagnostic("verified-rom-cached", { receivedBytes: rom.size, sizeVerified: true, sha256Computed: true });
        if (initialState || initialBattery)
          setNotice("A compatible save from this device is ready to restore.");
        else if (playerView !== "solo")
          setNotice(
            "Verified game cached on this device. ROM bytes remain in this browser and are not sent to a third-party emulator service.",
          );
      } catch (storageFailure) {
        setStorageOk(false);
        const errorCode = storageFailure && typeof storageFailure === "object" && "code" in storageFailure && typeof storageFailure.code === "string"
          ? storageFailure.code
          : storageFailure instanceof Error ? storageFailure.name : "unknown";
        const errorName = storageFailure instanceof Error && storageFailure.cause instanceof Error
          ? storageFailure.cause.name
          : storageFailure instanceof Error ? storageFailure.name : "unknown";
        const cause = storageFailure instanceof Error && storageFailure.cause instanceof Error ? storageFailure.cause : storageFailure;
        const errorDetail = cause instanceof Error ? cause.message.slice(0, 120) : "unknown";
        recordDiagnostic("verified-rom-cache-failed", { errorCode, errorName, errorDetail });
        setNotice(storedError(storageFailure));
      }

      const nonce = id();
      nonceRef.current = nonce;
      setFrameNonce(nonce);
      launchRef.current = {
        type: "pixzer-launch",
        nonce,
        sourceOrigin: window.location.origin,
        consoleId,
        core,
        controlScheme,
        title,
        rom,
        ...(directSameBoy ? { soundEnabled: gameSoundEnabled } : {}),
        ...(sameBoyDiagnosticsEnabled ? { diagnosticsEnabled: true } : {}),
        ...(initialState ? { initialState } : {}),
        ...(initialBattery ? { initialBattery } : {}),
      };
      beginSameBoyDiagnostic();
      recordSameBoyOperation("frame-load", "started");
      transitionPhase("launching", "launch-message-prepared", { receivedBytes: rom.size });
    } catch (caught) {
      if (controller.signal.aborted) {
        recordDiagnostic("authenticated-download-aborted");
        return;
      }
      transitionPhase("error", "download-validation-failed", {
        errorCode: caught instanceof Error && ["rom-load-failed", "drive-reauthorization-required"].includes(caught.message)
          ? caught.message
          : "integrity-or-network-failed",
        ...(downloadStatusRef.current === null ? {} : { httpStatus: downloadStatusRef.current }),
        receivedBytes: downloadBytesRef.current,
        expectedBytes: sizeBytes,
      });
      setError(
        caught instanceof Error && ["rom-load-failed", "drive-reauthorization-required"].includes(caught.message)
          ? safeError(caught.message)
          : "The authenticated download or integrity check failed. pixzer did not start the game with incomplete bytes.",
      );
      setTechnicalError(
        caught instanceof Error && ["rom-load-failed", "drive-reauthorization-required"].includes(caught.message)
          ? `Authenticated download failed with ${caught.message}.`
          : "Authenticated download, provider integrity, size, or local checksum validation failed.",
      );
    }
  }

  function onFrameLoad() {
    const frame = frameRef.current?.contentWindow;
    const launch = launchRef.current;
    if (!frame || !launch) return;
    if (!playerOrigin) return;
    recordSameBoyOperation("frame-load", "completed");
    recordSameBoyStage("iframe-loaded");
    recordDiagnostic("iframe-loaded", { playerOrigin });
    recordSameBoyOperation("rom-transfer", "started");
    frame.postMessage(launch, playerOrigin);
    recordSameBoyOperation("rom-transfer", "completed");
    recordSameBoyStage("rom-sent");
    launchRef.current = null;
    transitionPhase("loading", "launch-message-posted", {
      receivedBytes: launch.rom.size,
      appOrigin: launch.sourceOrigin,
      playerOrigin,
    });
    if (frameHandshakeTimeoutRef.current !== null)
      clearTimeout(frameHandshakeTimeoutRef.current);
    const startupTimeoutMs = sameBoyDiagnosticsEnabled ? 60_000 : 12_000;
    frameHandshakeTimeoutRef.current = setTimeout(() => {
      frameHandshakeTimeoutRef.current = null;
      failSameBoyDiagnostic("waiting-for-frame-status", "frame-status-timeout");
      transitionPhase("error", "iframe-handshake-timeout", { playerOrigin });
      setError(
        "The game file was downloaded and verified, but the isolated emulator did not start. The player origin may require sign-in or may be blocking this page from embedding it.",
      );
      setTechnicalError(
        `No emulator status message was received from ${playerOrigin} within ${startupTimeoutMs / 1000} seconds. Check that the player origin is reachable and permits this Preview in its frame policy.`,
      );
    }, startupTimeoutMs);
  }

  function updateGameSound(enabled: boolean) {
    setGameSoundEnabled(enabled);
    try { window.localStorage.setItem(soundPreferenceKey, String(enabled)); } catch { setNotice("Sound setting could not be saved on this device."); }
    if (directSameBoy) postToFrame({ type: "pixzer-command", command: "sound", enabled });
  }

  function updateHapticFeedback(enabled: boolean) {
    hapticFeedbackEnabledRef.current = enabled;
    setHapticFeedbackEnabled(enabled);
    try { window.localStorage.setItem(HAPTIC_FEEDBACK_KEY, String(enabled)); } catch { setNotice("Haptic setting could not be saved on this device."); }
  }

  function navigateToLibraryAfterSaves() {
    const saveQueue = saveQueueRef.current;
    void saveQueue.then(() => router.push("/library"), () => router.push("/library"));
  }

  function returnToLibrary() {
    setSoloMenuOpen(false);
    if (!directSameBoy || phase !== "ready" || !frameRef.current?.contentWindow) {
      stopGame();
      navigateToLibraryAfterSaves();
      return;
    }
    returningToLibraryRef.current = true;
    setNotice("Saving local game state before returning to the library…");
    postToFrame({ type: "pixzer-command", command: "shutdown" });
    returnToLibraryTimeoutRef.current = setTimeout(() => {
      returnToLibraryTimeoutRef.current = null;
      if (!returningToLibraryRef.current) return;
      returningToLibraryRef.current = false;
      frameRef.current?.remove();
      navigateToLibraryAfterSaves();
    }, 1_500);
  }

  function stopGame() {
    if (frameHandshakeTimeoutRef.current !== null) {
      clearTimeout(frameHandshakeTimeoutRef.current);
      frameHandshakeTimeoutRef.current = null;
    }
    abortRef.current?.abort();
    launchRef.current = null;
    frameRef.current?.remove();
    releaseAllInputs();
    setControlsOpen(false);
    pausedRef.current = false;
    setPaused(false);
    transitionPhase("idle", "player-stopped");
    setError(null);
    setProgress(0);
    setNotice("Player stopped. Local saves remain on this device.");
  }

  async function toggleFullscreen() {
    const element = containerRef.current;
    if (!element) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (element.requestFullscreen) await element.requestFullscreen();
      else
        setNotice(
          "Fullscreen is not available in this browser. The player remains responsive.",
        );
    } catch {
      setNotice(
        "Fullscreen was blocked by this browser; the player remains responsive.",
      );
    }
  }

  const isBusy =
    phase === "downloading" || phase === "verifying" || phase === "launching" || phase === "loading";
  const displayRatio: Record<ConsoleId, string> = {
    gb: "10 / 9",
    gbc: "10 / 9",
    gba: "3 / 2",
    nds: "2 / 3",
    n64: "4 / 3",
  };
  // Keep the setup/progress surface available until a core is actually ready.
  // The stored preference is applied again after a reload reaches ready.
  const soloView = (isGameBoyFamily ? gbVisualMode === "solo" : playerView === "solo") && phase === "ready";
  const compactReadyView = isGameBoyFamily && phase === "ready";
  function setShellColor(value: string) {
    const next = normalizeConsoleShellColor(consoleId, value);
    try {
      window.localStorage.setItem(shellColorKey, next);
      window.dispatchEvent(new Event("pixzer-control-preferences"));
    } catch {
      setNotice("This browser could not save the shell color preference. The current color remains active.");
    }
  }
  function setControlLabelPreference(value: string) {
    const next: ControlLabelMode | null = normalizeControlLabelMode(value);
    if (!next) return;
    try {
      window.localStorage.setItem(controlLabelKey, next);
      window.dispatchEvent(new Event("pixzer-control-preferences"));
    } catch {
      setNotice("This browser could not save the control label preference. The current setting remains active.");
    }
  }
  function updateSkinControlsPreference(patch: { opacity?: number; visible?: boolean }) {
    let current: { opacity?: number; visible?: boolean } = { opacity: 0.68, visible: true };
    try {
      const parsed: unknown = JSON.parse(window.localStorage.getItem(skinControlsKey) ?? "null");
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const value = parsed as Record<string, unknown>;
        current = {
          opacity: typeof value.opacity === "number" && Number.isFinite(value.opacity) ? Math.max(0.2, Math.min(1, value.opacity)) : 0.68,
          visible: typeof value.visible === "boolean" ? value.visible : true,
        };
      }
      window.localStorage.setItem(skinControlsKey, JSON.stringify({ ...current, ...patch }));
      window.dispatchEvent(new Event("pixzer-control-preferences"));
    } catch {
      setNotice("This browser could not save the skin preference. The current setting remains active.");
    }
  }
  function setDisplayMode(mode: "solo" | "full" | "modern" | "classic" | "transparent") {
    const currentMode = isGameBoyFamily ? gbVisualMode : playerView;
    if (mode !== currentMode) {
      releaseAllInputs();
      if (consoleId === "n64") for (const index of [16, 17, 18, 19, 20, 21, 22, 23]) sendInput(index, 0);
    }
    try {
      window.localStorage.setItem(playerViewKey, mode);
      window.dispatchEvent(new Event("pixzer-control-preferences"));
    } catch {
      setNotice("This browser could not save the display preference. The current view remains active.");
    }
    if (mode === "solo" && notice?.startsWith("Verified game cached on this device.")) setNotice(null);
    setSoloMenuOpen(false);
    containerRef.current?.focus({ preventScroll: true });
  }
  function openGameBoyControlEditor() {
    if (phase !== "ready") return;
    gameBoyControlEditorWasPausedRef.current = pausedRef.current;
    releaseAllInputs();
    if (!pausedRef.current) {
      sendCommand("pause");
      pausedRef.current = true;
      setPaused(true);
    }
    setGameBoyControlLayoutDraft(gameBoyControlLayout);
    setSoloMenuOpen(false);
    setGameBoyControlEditorOpen(true);
  }
  function updateGameBoyControlLayoutDraft(orientation: "portrait" | "landscape", id: GameBoyControlId, next: GameBoyControlAdjustment) {
    setGameBoyControlLayoutDraft((current) => ({ ...current, [orientation]: { ...current[orientation], [id]: next } }));
  }
  function closeGameBoyControlEditor(save: boolean) {
    if (save) {
      const validated = parseGameBoyControlLayout(gameBoyControlLayoutDraft);
      if (!validated) {
        setNotice("The control layout was invalid. Reset it to defaults before saving.");
        return;
      }
      try {
        window.localStorage.setItem(gameBoyControlLayoutKey, JSON.stringify(validated));
        window.dispatchEvent(new Event("pixzer-control-preferences"));
      } catch {
        setNotice("The control layout could not be saved on this device.");
        return;
      }
    }
    setGameBoyControlEditorOpen(false);
    if (!gameBoyControlEditorWasPausedRef.current) {
      sendCommand("resume");
      pausedRef.current = false;
      setPaused(false);
    }
    containerRef.current?.focus({ preventScroll: true });
  }
  return (
    <section
      className="space-y-4 focus-visible:outline-none"
      aria-label={`${coreConfig.systemName} player: ${title}`}
      data-player-hydrated={clientReady ? "true" : "false"}
      data-keyboard-input-surface={phase === "ready" ? "true" : "false"}
      ref={containerRef}
      tabIndex={0}
    >
      {phase !== "ready" && <PlayerLaunchPanel
        title={title}
        fileName={fileName}
        sizeBytes={sizeBytes}
        consoleId={consoleId}
        consoleName={coreConfig.systemName}
            coreName={directSameBoy ? "SameBoy" : coreConfig.displayName}
        coverImageId={coverImageId}
        phase={phase}
        progress={progress}
        error={error}
        technicalError={technicalError}
        sameBoyDiagnostic={sameBoyDiagnosticsEnabled ? {
          lastCompletedStage: sameBoyDiagnostic?.lastCompletedStage ? SAMEBOY_STAGE_LABELS[sameBoyDiagnostic.lastCompletedStage] : "Ninguna; esperando al iframe",
          elapsedMs: sameBoyDiagnostic?.elapsedMs ?? 0,
          ...(sameBoyDiagnostic?.failedStage ? { failedStage: sameBoyDiagnostic.failedStage } : {}),
          ...(sameBoyDiagnostic?.internalError ? { internalError: sameBoyDiagnostic.internalError } : {}),
          events: (sameBoyDiagnostic?.events ?? []).map((event) => ({
            label: SAMEBOY_OPERATION_LABELS[event.operation],
            event: event.event,
            elapsedMs: event.elapsedMs,
            ...(event.durationMs === undefined ? {} : { durationMs: event.durationMs }),
            ...(event.internalError === undefined ? {} : { internalError: event.internalError }),
          })),
        } : null}
        notice={notice}
        saveBusy={saveBusy}
        storageOk={storageOk}
        playerOriginConfigured={Boolean(playerOrigin)}
        playDisabled={isBusy || !clientReady}
        onPlay={() => void startGame()}
      />}

      {phase === "ready" && !soloView && !compactReadyView && <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-[.2em] text-accent">
            {coreConfig.systemName} · browser preview
          </p>
          <h2
            className="mt-1 break-words text-xl font-semibold"
            id="console-player-heading"
          >
            {title}
          </h2>
          <p className="mt-1 break-all text-xs text-muted">
            Original file: {fileName} · {(sizeBytes / 1_000_000).toFixed(1)} MB
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            className="min-h-10 rounded-lg border border-token px-3 text-sm"
            onClick={() => void toggleFullscreen()}
            type="button"
          >
            {isFullscreen ? "Exit fullscreen" : "Fullscreen"}
          </button>
          <button
            className="min-h-10 rounded-lg border border-token px-3 text-sm"
            onClick={stopGame}
            type="button"
          >
            Stop
          </button>
        </div>
      </div>}

      {(phase === "launching" || phase === "loading" || phase === "ready") && (
        <div data-player-view={playerView} className={`player-active-surface ${isFullscreen ? "h-full w-full overflow-y-auto bg-black p-3" : "mx-auto w-full"} ${soloView ? "max-w-6xl" : consoleId === "gb" || consoleId === "gbc" ? "max-w-xl" : consoleId === "gba" ? "max-w-5xl" : consoleId === "nds" ? "max-w-2xl" : "max-w-6xl"}`} ref={containerRef} tabIndex={-1}>
          {phase === "ready" && !isGameBoyFamily && <div className={`mb-2 flex flex-wrap items-center justify-between gap-2 ${soloView ? "rounded-xl border border-token bg-surface px-2 py-1.5" : ""}`}>
            <fieldset aria-label="Display mode" className="flex max-w-full flex-wrap items-center gap-1 rounded-xl border border-token bg-surface p-1">
              <legend className="sr-only">Display mode</legend>
              <button aria-pressed={soloView} className={`min-h-9 rounded-lg px-3 text-sm ${soloView ? "bg-accent font-semibold text-[var(--accent-contrast)]" : "text-muted"}`} onClick={() => setDisplayMode("solo")} type="button">Solo juego</button>
              <button aria-pressed={!soloView} className={`min-h-9 rounded-lg px-3 text-sm ${!soloView ? "bg-accent font-semibold text-[var(--accent-contrast)]" : "text-muted"}`} onClick={() => setDisplayMode("full")} type="button">Interfaz completa</button>
            </fieldset>
            {!soloView && <label className="flex min-h-10 items-center gap-2 rounded-xl border border-token bg-surface px-3 text-sm">
              <span>Shell color</span>
              <select aria-label="Console shell color" className="max-w-36 bg-transparent text-sm font-medium" data-testid="console-shell-color" onChange={(event) => setShellColor(event.currentTarget.value)} value={shellColor}>
                {shellColors.map((color) => <option key={color.id} value={color.id}>{color.label}</option>)}
              </select>
            </label>}
            {soloView && <div className="flex items-center gap-2"><button aria-expanded={soloMenuOpen} className="min-h-9 rounded-lg border border-token px-3 text-xs" onClick={() => setSoloMenuOpen((open) => !open)} type="button">{soloMenuOpen ? "Ocultar menú" : "Menú del juego"}</button></div>}
          </div>}
          {phase === "ready" && !isGameBoyFamily && soloView && soloMenuOpen && <nav aria-label="Game menu" className="mb-2 flex flex-wrap gap-2 rounded-xl border border-token bg-surface p-2">
            <a className="inline-flex min-h-10 items-center rounded-lg border border-token px-3 text-sm" href="/library">My Library</a>
            <button className="min-h-10 rounded-lg border border-token px-3 text-sm" onClick={stopGame} type="button">Stop player</button>
            <button className="min-h-10 rounded-lg border border-token px-3 text-sm" onClick={() => sendCommand("save")} type="button">Save state</button>
            <button className="min-h-10 rounded-lg border border-token px-3 text-sm" onClick={() => sendCommand("load")} type="button">Load state</button>
            <button className="min-h-10 rounded-lg border border-token px-3 text-sm" onClick={() => void toggleFullscreen()} type="button">{isFullscreen ? "Exit fullscreen" : "Fullscreen"}</button>
            <button className="min-h-10 rounded-lg border border-token px-3 text-sm" onClick={openControlSettings} type="button">Configure controls</button>
            <button className="min-h-10 rounded-lg border border-token px-3 text-sm" onClick={() => setDisplayMode("full")} type="button">Interfaz completa</button>
          </nav>}
          {phase === "ready" && !isGameBoyFamily && !soloView && <div className="mb-2 flex justify-end"><button aria-expanded={soloMenuOpen} className="min-h-9 rounded-xl border border-token bg-surface px-3 text-xs font-semibold" onClick={() => setSoloMenuOpen((open) => !open)} type="button">{soloMenuOpen ? "Cerrar menú" : "Menú"}</button></div>}
          {phase === "ready" && !isGameBoyFamily && !soloView && soloMenuOpen && <nav aria-label="Game menu" className="mb-2 grid grid-cols-2 gap-2 rounded-xl border border-token bg-surface p-2 sm:grid-cols-4">
            <button className="min-h-10 rounded-lg border border-token px-3 text-sm" onClick={() => { const next = !paused; sendCommand(next ? "pause" : "resume"); pausedRef.current = next; setPaused(next); }} type="button">{paused ? "Continuar" : "Pausar"}</button>
            <button className="min-h-10 rounded-lg border border-token px-3 text-sm" onClick={() => sendCommand("save")} type="button">Guardar partida</button>
            <button className="min-h-10 rounded-lg border border-token px-3 text-sm" onClick={() => sendCommand("load")} type="button">Cargar partida</button>
            <button className="min-h-10 rounded-lg border border-token px-3 text-sm" onClick={() => { if (window.confirm("Restart this game? The original Drive file will not change.")) sendCommand("restart"); }} type="button">Reiniciar</button>
            <button className="min-h-10 rounded-lg border border-token px-3 text-sm" onClick={() => void toggleFullscreen()} type="button">{isFullscreen ? "Salir de pantalla completa" : "Pantalla completa"}</button>
            <button className="min-h-10 rounded-lg border border-token px-3 text-sm" onClick={openControlSettings} type="button">Configurar controles</button>
            <a className="inline-flex min-h-10 items-center justify-center rounded-lg border border-token px-3 text-sm" href="/library">Volver a biblioteca</a>
          </nav>}
          {controlsOpen && phase === "ready" && !isGameBoyFamily && <section className="mb-3 rounded-2xl border border-token bg-surface-soft p-4" aria-label="Configure controls">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><h3 className="font-semibold">Configure controls</h3><p className="text-xs text-muted">Choose an action, then press an unused key. Changes are saved on this device for your account and console.</p></div>

            <button className="min-h-9 rounded-lg border border-token px-3 text-xs" onClick={restoreControlDefaults} type="button">Restore defaults</button>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
              {controlActions.map((action) => <button aria-pressed={keyCaptureAction === action.id} className={`flex min-h-11 items-center justify-between gap-2 rounded-lg border px-3 text-left text-sm ${keyCaptureAction === action.id ? "border-accent" : "border-token"}`} key={action.id} onClick={() => { setKeyConflict(null); setKeyCaptureAction(action.id); }} type="button"><span>{action.label}</span><kbd className="rounded border border-token bg-surface px-2 py-1 text-xs">{keyCaptureAction === action.id ? "Press key…" : keyLabel(keyboardBindings[action.id] ?? "")}</kbd></button>)}
            </div>
            {consoleId === "n64" && <fieldset className="mt-4 rounded-xl border border-token p-3">
              <legend className="px-1 text-sm font-medium">N64 controller ports</legend>
              <p className="mb-2 text-xs text-muted">Controls are sent only to the selected player ports. Player 1 is the default for normal games. This preference is saved on this device for this game.</p>
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                {[0, 1, 2, 3].map((index) => <label className="inline-flex min-h-9 items-center gap-2 text-sm" key={index}>
                  <input
                    checked={controllerPlayerIndexes.includes(index)}
                    onChange={(event) => updateControllerPlayer(index, event.currentTarget.checked)}
                    type="checkbox"
                  />
                  Player {index + 1} (port {index + 1})
                </label>)}
              </div>
            </fieldset>}
            {keyConflict && <p className="mt-2 text-sm text-accent" role="alert">{keyConflict}</p>}
            <button className="mt-3 min-h-9 rounded-lg border border-token px-3 text-xs" onClick={() => closeControlSettings(true)} type="button">Save control mappings</button>
          </section>}
          {controlsOpen && phase === "ready" && isGameBoyFamily && <ControlSettingsDialog actions={controlActions} captureAction={keyCaptureAction} consoleId={consoleId} gamepadBindings={gamepadDraft} keyboardBindings={keyboardDraft} message={controlDialogMessage} onCancel={() => closeControlSettings(false)} onCapture={(action) => { setPendingControlConflict(null); setControlDialogMessage(null); setKeyCaptureAction(action); }} onGamepadChange={updateGamepadDraft} onResolveConflict={resolveControlConflict} onRestoreDefaults={restoreControlDefaults} onSave={() => closeControlSettings(true)} pendingConflict={pendingControlConflict} />}
          <ConsoleHardware
            actions={controlActions}
            bindings={keyboardBindings}
            consoleId={consoleId}
            onAction={sendAction}
            onAnalog={sendInput}
            visualMode={isGameBoyFamily ? gbVisualMode : "legacy"}
            visualPressedActions={visualPressedActions}
            playerActive={phase === "ready" && !paused}
            screen={<iframe
              allow="autoplay; fullscreen; gamepad; screen-wake-lock"
              allowFullScreen
              className="mx-auto block h-auto w-full border-0 bg-black"
              key={frameNonce}
              onLoad={onFrameLoad}
              ref={frameRef}
              referrerPolicy="origin"
              sandbox="allow-scripts allow-same-origin allow-pointer-lock allow-downloads"
              src={`${playerOrigin}/${directSameBoy ? "sameboy-frame.html" : "player-frame.html"}`}
              style={{ aspectRatio: displayRatio[consoleId], imageRendering: "pixelated", maxWidth: consoleId === "nds" ? `min(100%, ${soloView ? "54.67vh" : "44vh"})` : consoleId === "n64" ? `min(100%, ${soloView ? "109vh" : "88vh"})` : undefined }}
              title={`${coreConfig.systemName} game ${title}`}
            />}
            shellColor={shellColor}
            solo={soloView}
            touchOpen={soloTouchControlsOpen}
            transparencyPreferenceKey={skinControlsKey}
            controlLabelMode={controlLabelMode}
            gameBoyControlLayout={gameBoyControlEditorOpen ? gameBoyControlLayoutDraft : gameBoyControlLayout}
            gameBoyControlLayoutEditing={gameBoyControlEditorOpen}
            onGameBoyControlLayoutChange={updateGameBoyControlLayoutDraft}
          />
          {phase === "ready" && isGameBoyFamily && <>
            <button aria-expanded={soloMenuOpen} aria-label={soloMenuOpen ? "Close game menu" : "Open game menu"} className="fixed right-[max(0.75rem,env(safe-area-inset-right))] top-[max(0.75rem,env(safe-area-inset-top))] z-[55] grid size-11 place-items-center rounded-full border border-white/15 bg-black/50 text-white shadow-lg backdrop-blur-md" data-testid="immersive-game-menu-toggle" onClick={() => setSoloMenuOpen((open) => !open)} type="button"><span aria-hidden="true">{soloMenuOpen ? "×" : "⋯"}</span></button>
            {soloMenuOpen && <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/55 p-0 backdrop-blur-[2px] sm:items-center sm:p-5" data-testid="immersive-game-menu" onClick={() => setSoloMenuOpen(false)}>
              <section aria-label="Game menu" aria-modal="true" className="max-h-[88dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl border border-token bg-surface p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-text shadow-2xl sm:rounded-3xl sm:p-6" onClick={(event) => event.stopPropagation()} role="dialog">
                <div className="mb-4 flex items-start justify-between gap-3"><div>{consoleId === "gb" && <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-accent">pixzer · Game Boy</p>}<h2 className="mt-1 text-lg font-semibold">{title}</h2></div><button aria-label="Close game menu" className="grid size-10 shrink-0 place-items-center rounded-full border border-token" onClick={() => setSoloMenuOpen(false)} type="button">×</button></div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <button className="min-h-11 rounded-xl bg-accent px-3 text-sm font-semibold text-[var(--accent-contrast)]" onClick={() => { sendCommand("resume"); pausedRef.current = false; setPaused(false); setSoloMenuOpen(false); }} type="button">Resume game</button>
                  {directSameBoy && <button aria-pressed={gameSoundEnabled} className="min-h-11 rounded-xl border border-token px-3 text-left text-sm" onClick={() => updateGameSound(!gameSoundEnabled)} type="button">Sound: {gameSoundEnabled ? "On" : "Off"}</button>}
                  {hapticFeedbackAvailable && <button aria-label={`Haptic feedback: ${hapticFeedbackEnabled ? "On" : "Off"}`} aria-pressed={hapticFeedbackEnabled} className="min-h-11 rounded-xl border border-token px-3 text-left text-sm" onClick={() => updateHapticFeedback(!hapticFeedbackEnabled)} type="button">Haptic feedback: {hapticFeedbackEnabled ? "On" : "Off"}</button>}
                  <button className="min-h-11 rounded-xl border border-token px-3 text-left text-sm" onClick={() => { if (window.confirm("¿Reiniciar esta partida?")) { sendCommand("restart"); setSoloMenuOpen(false); } }} type="button">Restart game</button>
                  <button className="min-h-11 rounded-xl border border-token px-3 text-left text-sm" onClick={returnToLibrary} type="button">Return to library</button>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 border-t border-token pt-3 sm:grid-cols-3">
                  <button className="min-h-11 rounded-xl border border-token px-3 text-sm" onClick={() => sendCommand("save")} type="button">Guardar partida</button>
                  <button className="min-h-11 rounded-xl border border-token px-3 text-sm" onClick={() => sendCommand("load")} type="button">Cargar partida</button>
                  <button className="min-h-11 rounded-xl border border-token px-3 text-sm" onClick={() => { openControlSettings(); setSoloMenuOpen(false); }} type="button">Configurar controles</button>
                  <button className="min-h-11 rounded-xl border border-token px-3 text-left text-sm" onClick={openGameBoyControlEditor} type="button">Customize controls</button>
                  <button className="min-h-11 rounded-xl border border-token px-3 text-sm" onClick={() => void toggleFullscreen()} type="button">{isFullscreen ? "Salir de pantalla completa" : "Pantalla completa"}</button>
                  {gbVisualMode === "solo" && <button aria-pressed={soloTouchControlsOpen} className="min-h-11 rounded-xl border border-token px-3 text-sm" onClick={() => setSoloTouchControlsOpen((open) => !open)} type="button">{soloTouchControlsOpen ? "Ocultar controles táctiles" : "Mostrar controles táctiles"}</button>}
                </div>
                {sameBoyDiagnosticsEnabled && sameBoyDiagnostic && <details className="mt-4 rounded-xl border border-token px-3" data-testid="sameboy-runtime-diagnostic">
                  <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">Technical details</summary>
                  <div className="select-text space-y-1 border-t border-token py-2 font-mono text-[11px] leading-4">
                    <p>Last completed stage: {sameBoyDiagnostic.lastCompletedStage ? SAMEBOY_STAGE_LABELS[sameBoyDiagnostic.lastCompletedStage] : "None"}</p>
                    <p>Elapsed: {sameBoyDiagnostic.elapsedMs} ms</p>
                    {sameBoyDiagnostic.failedStage && <p>Failed stage: {sameBoyDiagnostic.failedStage}</p>}
                    {sameBoyDiagnostic.internalError && <p>Sanitized error: {sameBoyDiagnostic.internalError}</p>}
                    {sameBoyDiagnostic.events.map((event, index) => <p className="break-words" key={`${event.operation}-${event.event}-${index}`}>
                      {SAMEBOY_OPERATION_LABELS[event.operation]}: {event.event} at {event.elapsedMs} ms{event.durationMs === undefined ? "" : ` (${event.durationMs} ms)`}{event.internalError ? `; ${event.internalError}` : ""}
                    </p>)}
                    <section aria-label="Audio A/B comparison" className="mt-3 grid gap-2 border-t border-token pt-3" data-testid="sameboy-audio-ab-comparison">
                      <p className="font-sans text-xs font-semibold">A/B test tone (440 Hz)</p>
                      <button className="min-h-10 w-fit rounded-lg border border-token px-3 font-sans text-xs" disabled={sameBoyMainAudioTestPending} onClick={runSameBoyMainAudioTest} type="button">
                        {sameBoyMainAudioTestPending ? "Measuring main page…" : "Test sound on main page"}
                      </button>
                      <p className="font-sans text-xs font-semibold">Local WAV via HTMLAudioElement</p>
                      <button className="min-h-10 w-fit rounded-lg border border-token px-3 font-sans text-xs" onClick={runSameBoyMainHtmlAudioTest} type="button">Test WAV on main page</button>
                      <p className="font-sans text-xs text-subtle">Then use “Test sound” inside the player iframe. Measurements remain here for this browser session.</p>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {(["main", "iframe"] as const).map((path) => {
                          const measurement = sameBoyAudioComparison[path];
                          return <div className="rounded-lg border border-token p-2" key={path}>
                            <p className="font-sans text-xs font-semibold">{path === "main" ? "Main page" : "Player iframe"}</p>
                            {measurement ? <>
                              <p>Context: {measurement.contextState}{measurement.contextSampleRate === null ? "" : ` · ${measurement.contextSampleRate} Hz`}</p>
                              <p>audioSession: {measurement.audioSessionAvailable ? `${measurement.audioSessionType} / ${measurement.audioSessionState}` : "unavailable"}</p>
                              <p>RMS: {measurement.rms.toFixed(4)} · peak: {measurement.peak.toFixed(4)} · {measurement.signalDetected ? "signal detected" : "no signal"}</p>
                              <p>Elapsed: {measurement.durationMs} ms</p>
                            </> : <p className="text-subtle">Not tested</p>}
                          </div>;
                        })}
                      </div>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {(["main", "iframe"] as const).map((path) => {
                          const result = sameBoyHtmlAudioComparison[path];
                          return <div className="rounded-lg border border-token p-2" key={`wav-${path}`}>
                            <p className="font-sans text-xs font-semibold">WAV · {path === "main" ? "Main page" : "Player iframe"}</p>
                            {result ? <>
                              <p>play(): {result.playResult} · media: {result.playbackState}{result.errorName ? ` · ${result.errorName}` : ""}</p>
                              <p>readyState: {result.readyState} · networkState: {result.networkState} · time: {result.currentTime.toFixed(2)} / {result.duration?.toFixed(2) ?? "?"} s</p>
                              <p>audioSession: {result.audioSessionAvailable ? `${result.audioSessionType} / ${result.audioSessionState}` : "unavailable"} · {result.elapsedMs} ms</p>
                            </> : <p className="text-subtle">Not tested</p>}
                          </div>;
                        })}
                      </div>
                    </section>
                  </div>
                </details>}
                <div className="mt-4 grid gap-3 rounded-2xl border border-token p-3 sm:grid-cols-2">
                  <label className="grid gap-1 text-xs font-medium">Skin<select aria-label={`${consoleId === "gbc" ? "Game Boy Color" : "Game Boy"} skin`} className="min-h-10 rounded-lg border border-token bg-surface px-2 text-sm" onChange={(event) => { const mode = event.currentTarget.value; if (mode === "modern" || mode === "classic" || mode === "transparent" || mode === "solo") { setDisplayMode(mode); setSoloMenuOpen(false); } }} value={gbVisualMode}><option value="modern">Moderno</option><option value="classic">Clásico</option><option value="transparent">Transparente</option><option value="solo">Solo juego</option></select></label>
                  <label className="grid gap-1 text-xs font-medium">Color<select aria-label="Console shell color" className="min-h-10 rounded-lg border border-token bg-surface px-2 text-sm" data-testid="console-shell-color" onChange={(event) => setShellColor(event.currentTarget.value)} value={shellColor}>{shellColors.map((color) => <option key={color.id} value={color.id}>{color.label}</option>)}</select></label>
                  <label className="grid gap-1 text-xs font-medium sm:col-span-2">Etiquetas de controles<select aria-label="Etiquetas de controles" className="min-h-10 rounded-lg border border-token bg-surface px-2 text-sm" data-testid="control-label-mode" onChange={(event) => setControlLabelPreference(event.currentTarget.value)} value={controlLabelMode}><option value="console">Botones de consola</option><option value="keys">Teclas asignadas</option><option value="both">Botones y teclas</option><option value="none">Sin etiquetas</option></select></label>
                  {gbVisualMode === "transparent" && <label className="grid gap-1 text-xs font-medium sm:col-span-2">Opacidad de controles<input aria-label="Control opacity" className="w-full accent-[var(--accent)]" max="100" min="20" onChange={(event) => updateSkinControlsPreference({ opacity: Number(event.currentTarget.value) / 100 })} type="range" value={(() => { try { const value: unknown = JSON.parse(window.localStorage.getItem(skinControlsKey) ?? "null"); return value && typeof value === "object" && "opacity" in value && typeof value.opacity === "number" ? Math.round(value.opacity * 100) : 68; } catch { return 68; } })()} /></label>}
                  {gbVisualMode !== "solo" && <button className="min-h-10 rounded-lg border border-token px-3 text-sm" onClick={() => updateSkinControlsPreference({ visible: true })} type="button">Mostrar controles</button>}
                  {gbVisualMode !== "solo" && <button className="min-h-10 rounded-lg border border-token px-3 text-sm" onClick={() => updateSkinControlsPreference({ visible: false })} type="button">Ocultar controles</button>}
                </div>
                <div className="mt-4 border-t border-token pt-3"><a className="flex min-h-11 items-center rounded-xl px-3 text-sm text-muted hover:bg-surface-soft hover:text-text" href="/library">Volver a la biblioteca</a></div>
              </section>
            </div>}
          </>}
          {phase === "ready" && gameBoyControlEditorOpen && <div aria-label="Customize controls" className="fixed left-1/2 top-[max(0.5rem,env(safe-area-inset-top))] z-[65] flex -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-xl border border-white/20 bg-black/80 p-2 text-white shadow-xl backdrop-blur-md" data-testid="control-layout-editor-toolbar" role="group">
            <span className="px-1 text-xs font-semibold">Drag a control · drag ↘ to resize</span>
            <button className="min-h-10 rounded-lg bg-white px-3 text-sm font-semibold text-black" data-testid="control-layout-save" onClick={() => closeGameBoyControlEditor(true)} type="button">Save</button>
            <button className="min-h-10 rounded-lg border border-white/50 px-3 text-sm" data-testid="control-layout-cancel" onClick={() => closeGameBoyControlEditor(false)} type="button">Cancel</button>
            <button className="min-h-10 rounded-lg border border-white/50 px-3 text-sm" data-testid="control-layout-reset" onClick={() => setGameBoyControlLayoutDraft(defaultGameBoyControlLayout())} type="button">Reset to default</button>
          </div>}
          {phase === "ready" && soloView && <p className="sr-only" aria-live="polite">Solo game view. Keyboard and physical controller inputs remain enabled.</p>}
          {phase === "ready" && soloView && notice && <p className="mt-2 text-center text-xs text-muted" role="status">{saveBusy ? "Saving locally… " : ""}{notice}</p>}
        </div>
      )}
      {phase === "ready" && !soloView && !compactReadyView && <p className="text-xs leading-5 text-subtle">
        ROM bytes load through pixzer&apos;s authenticated, integrity-checked
        download route and are passed only to this cross-origin browser frame.
        Emulator assets are served from pixzer&apos;s separate player origin.
        Saves remain in this device&apos;s account partition and are separated
        by game checksum, core, version, and save type.
      </p>}
    </section>
  );
}
