"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createIndexedDbOfflineRepository } from "@/features/offline/storage/indexeddb-repository";
import { sha256Blob, verifyBlobSha256 } from "@/features/offline/checksum";
import type {
  SaveArtifactKind,
  SaveVersionRecord,
} from "@/features/offline/contracts";
import {
  PLAYER_MAX_ROM_BYTES,
  PLAYER_MAX_SAVE_BYTES,
  parsePlayerFrameMessage,
  resolvePlayerOrigin,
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
  displayInputValue,
  getConsoleActions,
  getDefaultKeyboardBindings,
  isAllowedKeyCode,
  keyLabel,
  normalizeControllerPlayerIndexes,
  normalizeKeyboardBindings,
  normalizePlayerView,
  playerViewStorageKey,
  rebindKeyboardAction,
  subscribeControlPreferences,
} from "@/features/emulator/input-controls.mjs";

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
  gameId: string;
  userId: string;
  consoleId: ConsoleId;
  title: string;
  fileName: string;
  sizeBytes: number;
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
  diagnosticsEnabled?: boolean;
  initialState?: Blob;
  initialBattery?: Blob;
};

type PlayerPhase = "idle" | "downloading" | "launching" | "loading" | "ready" | "error";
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
};
const PLAYER_DIAGNOSTICS_KEY = "pixzer-player-diagnostics-v1";
const subscribeToClientReadiness = () => () => {};
const getClientReadinessSnapshot = () => true;
const getServerReadinessSnapshot = () => false;
function readControlPreference(key: string): string {
  try { return window.localStorage.getItem(key) ?? ""; } catch { return ""; }
}

function bytesForMessage(value: Uint8Array | ArrayBuffer): Uint8Array {
  return value instanceof Uint8Array
    ? value.slice()
    : new Uint8Array(value.slice(0));
}

function ControlButton({
  action,
  binding,
  onInput,
  small = false,
  display,
  dpad = false,
}: {
  action: { id: string; label: string };
  binding?: string;
  onInput: (action: string, pressed: boolean) => void;
  small?: boolean;
  display?: string;
  dpad?: boolean;
}) {
  const activePointers = useRef(new Set<number>());
  const pressedAt = useRef<number | null>(null);
  const pendingRelease = useRef<number | null>(null);
  const keyName = binding ? keyLabel(binding) : "";
  function release(event: React.PointerEvent<HTMLButtonElement>) {
    if (!activePointers.current.delete(event.pointerId)) return;
    if (activePointers.current.size > 0) return;
    const elapsed = performance.now() - (pressedAt.current ?? performance.now());
    pressedAt.current = null;
    const remaining = Math.max(0, 50 - elapsed);
    if (remaining > 0) {
      pendingRelease.current = window.setTimeout(() => {
        pendingRelease.current = null;
        onInput(action.id, false);
      }, remaining);
    } else {
      onInput(action.id, false);
    }
  }
  useEffect(() => () => {
    if (pendingRelease.current !== null) window.clearTimeout(pendingRelease.current);
    if (activePointers.current.size > 0 || pendingRelease.current !== null)
      onInput(action.id, false);
    activePointers.current.clear();
    pendingRelease.current = null;
    pressedAt.current = null;
  }, [action.id, onInput]);
  return (
    <button
      aria-label={`${action.label}${keyName ? `, keyboard ${keyName}` : ""}`}
      className={`${dpad ? "h-full w-full min-w-0 rounded-lg p-0 text-lg" : small ? "min-h-9 min-w-16 rounded-full px-3 text-xs" : "h-14 min-w-14 rounded-full px-4 text-lg font-bold shadow-md sm:h-16 sm:min-w-16"} touch-none select-none border border-black/20 bg-[#efefec] text-[#252525] active:translate-y-0.5 active:bg-accent active:text-white dark:border-white/15 dark:bg-[#303030] dark:text-white`}
      onClick={(event) => {
        if (event.detail === 0) {
          onInput(action.id, true);
          onInput(action.id, false);
        }
      }}
      onContextMenu={(event) => event.preventDefault()}
      onLostPointerCapture={release}
      onPointerCancel={release}
      onPointerDown={(event) => {
        event.preventDefault();
        if (pendingRelease.current !== null) {
          window.clearTimeout(pendingRelease.current);
          pendingRelease.current = null;
        }
        const alreadyPressed = activePointers.current.size > 0;
        event.currentTarget.setPointerCapture(event.pointerId);
        activePointers.current.add(event.pointerId);
        if (!alreadyPressed) {
          pressedAt.current = performance.now();
          onInput(action.id, true);
        }
      }}
      onPointerUp={release}
      title={`${action.label}${keyName ? ` · ${keyName}` : ""}`}
      type="button"
    >
      {display ?? (action.label === "Select" ? "SELECT" : action.label === "Start" ? "START" : action.label.replace("D-pad ", ""))}
      {dpad && binding && <span className="block text-[9px] font-medium opacity-65">{keyName}</span>}
      {!dpad && binding && <kbd className={`${small ? "ml-1 rounded border border-current/25 px-1 py-0.5 text-[9px]" : "ml-1 block text-[9px] font-medium opacity-65"}`}>{keyName}</kbd>}
    </button>
  );
}

function DPad({ bindings, onInput }: { bindings: Record<string, string>; onInput: (action: string, pressed: boolean) => void }) {
  const directions = [
    ["", "up", ""],
    ["left", "", "right"],
    ["", "down", ""],
  ];
  const glyph: Record<string, string> = { up: "▲", down: "▼", left: "◀", right: "▶" };
  return (
    <div aria-label="Directional pad" className="grid h-[132px] w-[132px] shrink-0 grid-cols-3 grid-rows-3 gap-1 sm:h-[148px] sm:w-[148px]">
      {directions.flatMap((row, rowIndex) => row.map((action, columnIndex) => action ? (
        <ControlButton action={{ id: action, label: `Move ${action}` }} binding={bindings[action]} display={glyph[action]} dpad key={`${rowIndex}-${columnIndex}`} onInput={onInput} />
      ) : <span aria-hidden="true" className="grid place-items-center" key={`${rowIndex}-${columnIndex}`}>{rowIndex === 1 && columnIndex === 1 ? <span className="h-9 w-9 rounded-full bg-[#aeb0aa] dark:bg-[#424242]" /> : null}</span>))}
    </div>
  );
}

function AnalogStick({ bindings, onInput }: { bindings: Record<string, string>; onInput: (index: number, value: number) => void }) {
  const pointerRef = useRef<number | null>(null);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  function move(event: React.PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = Math.max(-1, Math.min(1, (event.clientX - (bounds.left + bounds.width / 2)) / (bounds.width / 2)));
    const y = Math.max(-1, Math.min(1, (event.clientY - (bounds.top + bounds.height / 2)) / (bounds.height / 2)));
    setPosition({ x, y });
    onInput(x >= 0 ? 16 : 17, Math.round(Math.abs(x) * 0x7fff));
    onInput(y >= 0 ? 18 : 19, Math.round(Math.abs(y) * 0x7fff));
  }
  function release() {
    pointerRef.current = null;
    setPosition({ x: 0, y: 0 });
    for (const index of [16, 17, 18, 19]) onInput(index, 0);
  }
  return (
    <div
      aria-label="Nintendo 64 analog stick"
      className="relative h-28 w-28 touch-none rounded-full border-4 border-[#aaa] bg-[#e5e5e0] shadow-inner dark:border-[#555] dark:bg-[#202020]"
      onLostPointerCapture={release}
      onPointerCancel={(event) => { if (pointerRef.current === event.pointerId) release(); }}
      onPointerDown={(event) => { event.preventDefault(); pointerRef.current = event.pointerId; event.currentTarget.setPointerCapture(event.pointerId); move(event); }}
      onPointerMove={(event) => { if (pointerRef.current === event.pointerId) move(event); }}
      onPointerUp={(event) => { if (pointerRef.current === event.pointerId) release(); }}
      role="group"
      style={{ touchAction: "none" }}
    >
      <span className="pointer-events-none absolute left-1/2 top-1/2 h-11 w-11 rounded-full border border-black/20 bg-white shadow-md dark:border-white/15 dark:bg-[#555]" style={{ transform: `translate(calc(-50% + ${position.x * 36}px), calc(-50% + ${position.y * 36}px))` }} />
      <span className="absolute -bottom-6 left-1/2 -translate-x-1/2 whitespace-nowrap text-[10px] text-muted" aria-hidden="true">{keyLabel(bindings.stickUp ?? "")} {keyLabel(bindings.stickLeft ?? "")} {keyLabel(bindings.stickDown ?? "")} {keyLabel(bindings.stickRight ?? "")}</span>
    </div>
  );
}

function N64CButtons({ actions, bindings, onInput }: { actions: Array<{ id: string; label: string }>; bindings: Record<string, string>; onInput: (action: string, pressed: boolean) => void }) {
  const directions = [
    ["", "cUp", ""],
    ["cLeft", "", "cRight"],
    ["", "cDown", ""],
  ];
  const glyph: Record<string, string> = { cUp: "C▲", cDown: "C▼", cLeft: "C◀", cRight: "C▶" };
  return <div aria-label="Nintendo 64 C buttons" className="grid h-[104px] w-[104px] grid-cols-3 grid-rows-3 gap-1">{directions.flatMap((row, rowIndex) => row.map((id, columnIndex) => {
    if (!id) return <span aria-hidden="true" key={`${rowIndex}-${columnIndex}`} />;
    const action = actions.find((item) => item.id === id);
    return action ? <ControlButton action={action} binding={bindings[id]} display={glyph[id]} dpad key={id} onInput={onInput} /> : <span aria-hidden="true" key={id} />;
  }))}</div>;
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
  gameId,
  userId,
  consoleId,
  title,
  fileName,
  sizeBytes,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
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
  const core = coreConfig.core;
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
  const [notice, setNotice] = useState<string | null>(null);
  const [saveBusy, setSaveBusy] = useState(false);
  const [storageOk, setStorageOk] = useState(true);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [soloMenuOpen, setSoloMenuOpen] = useState(false);
  const [soloTouchControlsOpen, setSoloTouchControlsOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [keyCaptureAction, setKeyCaptureAction] = useState<string | null>(null);
  const [keyConflict, setKeyConflict] = useState<string | null>(null);
  const keyStorageKey = controlPreferenceStorageKey(userId, consoleId);
  const controllerPlayerKey = controllerPlayerStorageKey(userId, gameId);
  const playerViewKey = playerViewStorageKey(userId, consoleId);
  const storedBindings = useSyncExternalStore(
    subscribeControlPreferences,
    () => readControlPreference(keyStorageKey),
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
  const playerView = normalizePlayerView(storedPlayerView || "full");
  let storedBindingValue: unknown = null;
  try { storedBindingValue = storedBindings ? JSON.parse(storedBindings) : null; } catch { storedBindingValue = null; }
  const keyboardBindings = normalizeKeyboardBindings(consoleId, storedBindingValue);
  let storedControllerPlayerValue: unknown = null;
  try { storedControllerPlayerValue = storedControllerPlayers ? JSON.parse(storedControllerPlayers) : null; } catch { storedControllerPlayerValue = null; }
  const controllerPlayerIndexes = normalizeControllerPlayerIndexes(storedControllerPlayerValue);
  const keyboardBindingsRef = useRef(keyboardBindings);
  const pressedKeysRef = useRef(new Set<string>());
  const [paused, setPaused] = useState(false);
  const keyCaptureActionRef = useRef(keyCaptureAction);
  const playerOrigin =
    resolvePlayerOrigin(
      configuredPlayerOrigin,
      typeof window === "undefined" ? "" : window.location.origin,
    ) ?? "";
  const controlActions = getConsoleActions(consoleId);
  const defaultBindings = getDefaultKeyboardBindings(consoleId);
  useEffect(() => { keyboardBindingsRef.current = keyboardBindings; }, [keyboardBindings]);
  useEffect(() => { keyCaptureActionRef.current = keyCaptureAction; }, [keyCaptureAction]);
  useEffect(() => {
    const updateFullscreen = () => setIsFullscreen(document.fullscreenElement === containerRef.current);
    document.addEventListener("fullscreenchange", updateFullscreen);
    return () => document.removeEventListener("fullscreenchange", updateFullscreen);
  }, []);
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

  const assignKeyboardBinding = useCallback((action: string, code: string) => {
    const result = rebindKeyboardAction(consoleId, keyboardBindingsRef.current, action, code);
    if (!result.ok) {
      setKeyConflict(
        result.reason === "conflict" && result.conflict
          ? `${keyLabel(code)} is already assigned to ${controlActions.find((entry) => entry.id === result.conflict)?.label ?? result.conflict}.`
          : "That key cannot be used for a game control.",
      );
      setKeyCaptureAction(null);
      return;
    }
    setKeyConflict(null);
    setKeyCaptureAction(null);
    try {
      window.localStorage.setItem(keyStorageKey, JSON.stringify(result.bindings));
      keyboardBindingsRef.current = result.bindings;
      window.dispatchEvent(new Event("pixzer-control-preferences"));
    } catch { setKeyConflict("This browser could not save the control preference locally."); }
    pressedKeysRef.current.clear();
  }, [consoleId, controlActions, keyStorageKey]);

  const sendInput = useCallback((inputIndex: number, inputValue: number) => {
    if (phaseRef.current !== "ready" || !Number.isInteger(inputValue)) return;
    postToFrame({
      type: "pixzer-input",
      inputIndex,
      inputValue,
      playerIndexes: consoleId === "n64" ? controllerPlayerIndexes : [0],
    });
  }, [consoleId, controllerPlayerIndexes, postToFrame]);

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

  const sendAction = useCallback((action: string, pressed: boolean) => {
    const inputIndex = actionInputIndex(consoleId, action);
    if (inputIndex === null) return;
    sendInput(inputIndex, displayInputValue(inputIndex, pressed));
  }, [consoleId, sendInput]);

  const handleKey = useCallback((code: string, pressed: boolean) => {
    const captureAction = keyCaptureActionRef.current;
    if (captureAction) {
      if (pressed && isAllowedKeyCode(code)) assignKeyboardBinding(captureAction, code);
      return;
    }
    if (phaseRef.current !== "ready") return;
    const action = actionForKeyboardCode(consoleId, keyboardBindingsRef.current, code);
    if (!action) return;
    if (pressed) {
      if (pressedKeysRef.current.has(code)) return;
      pressedKeysRef.current.add(code);
      sendAction(action, true);
    } else {
      pressedKeysRef.current.delete(code);
      sendAction(action, false);
    }
  }, [assignKeyboardBinding, consoleId, sendAction]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target;
      const editing = target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(target.tagName));
      if (editing && !keyCaptureAction) return;
      if (keyCaptureAction) {
        if (event.code === "Escape") {
          event.preventDefault();
          setKeyCaptureAction(null);
          setKeyConflict(null);
          return;
        }
        if (isAllowedKeyCode(event.code)) event.preventDefault();
      }
      handleKey(event.code, true);
    }
    function onKeyUp(event: KeyboardEvent) { handleKey(event.code, false); }
    function releaseHeld() {
      for (const code of pressedKeysRef.current) handleKey(code, false);
      pressedKeysRef.current.clear();
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", releaseHeld);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", releaseHeld);
      releaseHeld();
    };
  }, [handleKey, keyCaptureAction]);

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
    [consoleId, controlScheme, core, gameId, repository, userId],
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
        recordDiagnostic("iframe-handshake-received");
        return;
      }
      if (message.type === "key-input") {
        handleKey(message.code, message.pressed);
        return;
      }
      if (message.type === "diagnostic") {
        recordDiagnostic(message.code, {
          ...(message.bytes === undefined ? {} : { receivedBytes: message.bytes }),
          ...(message.errorCode === undefined ? {} : { errorCode: message.errorCode }),
        });
        return;
      }
      if (message.type === "status") {
        if (message.status === "ready") {
          transitionPhase("ready", "core-game-started");
          setError(null);
        } else if (message.status === "loading") {
          transitionPhase("loading", "iframe-core-loading");
        } else {
          transitionPhase("error", "iframe-reported-error", {
            errorCode: message.errorCode ?? "emulator-failed",
          });
          setError(safeError(message.errorCode));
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
        transitionPhase("idle", "iframe-exited");
        setNotice("Player closed. Local saves remain on this device.");
      }
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [handleKey, loadLocalSave, playerOrigin, postToFrame, recordDiagnostic, saveLocal, transitionPhase]);

  useEffect(
    () => () => {
      abortRef.current?.abort();
      repository.close();
    },
    [repository],
  );

  async function startGame() {
    if (phase === "downloading" || phase === "launching" || phase === "loading")
      return;
    if (!playerOrigin) {
      transitionPhase("error", "launch-rejected-player-origin");
      setError(
        "A separate, trusted player origin is not configured. The emulator was not started.",
      );
      return;
    }
    if (
      !Number.isSafeInteger(sizeBytes) ||
      sizeBytes <= 0 ||
      sizeBytes > PLAYER_MAX_ROM_BYTES
    ) {
      transitionPhase("error", "launch-rejected-rom-size", { expectedBytes: sizeBytes });
      setError("This game is larger than the browser player limit of 256 MiB.");
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setError(null);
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
      if (!response.ok || !response.body) throw new Error("rom-load-failed");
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
        await repo.putVerifiedGame(
          { userId },
          {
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
          },
        );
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
        ...(process.env.NODE_ENV === "development" ? { diagnosticsEnabled: true } : {}),
        ...(initialState ? { initialState } : {}),
        ...(initialBattery ? { initialBattery } : {}),
      };
      transitionPhase("launching", "launch-message-prepared", { receivedBytes: rom.size });
    } catch (caught) {
      if (controller.signal.aborted) {
        recordDiagnostic("authenticated-download-aborted");
        return;
      }
      transitionPhase("error", "download-validation-failed", {
        errorCode: caught instanceof Error && caught.message === "rom-load-failed" ? "rom-load-failed" : "integrity-or-network-failed",
        ...(downloadStatusRef.current === null ? {} : { httpStatus: downloadStatusRef.current }),
        receivedBytes: downloadBytesRef.current,
        expectedBytes: sizeBytes,
      });
      setError(
        caught instanceof Error && caught.message === "rom-load-failed"
          ? safeError("rom-load-failed")
          : "The authenticated download or integrity check failed. pixzer did not start the game with incomplete bytes.",
      );
    }
  }

  function onFrameLoad() {
    const frame = frameRef.current?.contentWindow;
    const launch = launchRef.current;
    if (!frame || !launch) return;
    if (!playerOrigin) return;
    recordDiagnostic("iframe-loaded", { playerOrigin });
    frame.postMessage(launch, playerOrigin);
    launchRef.current = null;
    transitionPhase("loading", "launch-message-posted", {
      receivedBytes: launch.rom.size,
      appOrigin: launch.sourceOrigin,
      playerOrigin,
    });
  }

  function stopGame() {
    abortRef.current?.abort();
    launchRef.current = null;
    frameRef.current?.remove();
    for (const code of pressedKeysRef.current) {
      const action = Object.entries(keyboardBindings).find(([, assigned]) => assigned === code)?.[0];
      if (action) sendAction(action, false);
    }
    pressedKeysRef.current.clear();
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
    phase === "downloading" || phase === "launching" || phase === "loading";
  const displayRatio: Record<ConsoleId, string> = {
    gb: "10 / 9",
    gbc: "10 / 9",
    gba: "3 / 2",
    nds: "2 / 3",
    n64: "4 / 3",
  };
  // Keep the setup/progress surface available until a core is actually ready.
  // The stored preference is applied again after a reload reaches ready.
  const soloView = playerView === "solo" && phase === "ready";
  const isHandheld = consoleId === "gb" || consoleId === "gbc";
  const deviceName: Record<ConsoleId, string> = {
    gb: "GAME BOY",
    gbc: "GAME BOY COLOR",
    gba: "GAME BOY ADVANCE",
    nds: "NINTENDO DS",
    n64: "NINTENDO 64 CONTROLLER",
  };
  function setDisplayMode(mode: "solo" | "full") {
    if (mode !== playerView) {
      for (const code of pressedKeysRef.current) {
        const action = actionForKeyboardCode(consoleId, keyboardBindingsRef.current, code);
        if (action) sendAction(action, false);
      }
      pressedKeysRef.current.clear();
      for (const action of controlActions) sendAction(action.id, false);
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
  }
  return (
    <section
      className="space-y-4"
      aria-labelledby="console-player-heading"
      data-player-hydrated={clientReady ? "true" : "false"}
    >
      {!soloView && <div className="flex flex-wrap items-end justify-between gap-3">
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
          {phase === "ready" && (
            <button
              className="min-h-10 rounded-lg border border-token px-3 text-sm"
              onClick={() => void toggleFullscreen()}
              type="button"
            >
              {isFullscreen ? "Exit fullscreen" : "Fullscreen"}
            </button>
          )}
          {phase !== "idle" && (
            <button
              className="min-h-10 rounded-lg border border-token px-3 text-sm"
              onClick={stopGame}
              type="button"
            >
              Stop
            </button>
          )}
        </div>
      </div>}

      {!soloView && <div className="rounded-2xl border border-token bg-surface-soft p-4">
        <p className="text-sm font-medium">Emulator core</p>
        <p className="mt-2 text-xs text-muted">
          Pinned {coreConfig.displayName} core · experimental and not yet
          validated for this console. pixzer does not distribute BIOS or
          firmware.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            className="min-h-11 rounded-lg bg-accent px-4 text-sm font-semibold text-[var(--accent-contrast)] disabled:opacity-50"
            disabled={isBusy || !clientReady}
            onClick={() => void startGame()}
            type="button"
          >
            {phase === "downloading"
              ? "Downloading…"
              : phase === "loading" || phase === "launching"
                ? "Starting…"
                : phase === "ready"
                  ? "Restart game"
                  : "Play"}
          </button>
          {phase === "downloading" && (
            <span className="text-xs text-muted">
              Verified download: {Math.round(progress * 100)}%
            </span>
          )}
          {phase === "loading" && (
            <span className="text-xs text-muted">
              Loading the pinned {coreConfig.displayName} core…
            </span>
          )}
          {phase === "ready" && (
            <span className="text-xs text-muted">
              Game running. Use the keyboard, gamepad, or console controls below.
              If audio is blocked by autoplay, click the display once to enable it.
            </span>
          )}
        </div>
        {phase === "downloading" && (
          <progress
            aria-label="Verified game download"
            className="mt-3 block h-2 w-full accent-[var(--accent)]"
            max={1}
            value={progress}
          />
        )}
        {error && (
          <p className="mt-3 text-sm text-accent" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className="mt-3 text-xs leading-5 text-muted" role="status">
            {saveBusy ? "Saving locally… " : ""}
            {notice}
          </p>
        )}
        {!storageOk && (
          <p className="mt-2 text-xs text-accent">
            Persistent local save support is unavailable; no cloud save sync is
            configured.
          </p>
        )}
      </div>}

      {(phase === "launching" || phase === "loading" || phase === "ready") && (
        <div data-player-view={playerView} className={`${isFullscreen ? "h-full w-full overflow-y-auto bg-black p-3" : "mx-auto w-full"} ${soloView ? "max-w-6xl" : isHandheld ? "max-w-xl" : consoleId === "gba" ? "max-w-5xl" : consoleId === "nds" ? "max-w-2xl" : "max-w-6xl"}`} ref={containerRef}>
          {phase === "ready" && <div className={`mb-2 flex flex-wrap items-center justify-between gap-2 ${soloView ? "rounded-xl border border-token bg-surface px-2 py-1.5" : ""}`}>
            <fieldset aria-label="Display mode" className="flex items-center gap-1 rounded-xl border border-token bg-surface p-1">
              <legend className="sr-only">Display mode</legend>
              <button aria-pressed={soloView} className={`min-h-9 rounded-lg px-3 text-sm ${soloView ? "bg-accent font-semibold text-[var(--accent-contrast)]" : "text-muted"}`} onClick={() => setDisplayMode("solo")} type="button">Solo juego</button>
              <button aria-pressed={!soloView} className={`min-h-9 rounded-lg px-3 text-sm ${!soloView ? "bg-accent font-semibold text-[var(--accent-contrast)]" : "text-muted"}`} onClick={() => setDisplayMode("full")} type="button">Interfaz completa</button>
            </fieldset>
            {soloView && <div className="flex items-center gap-2">
              <button aria-expanded={soloMenuOpen} className="min-h-9 rounded-lg border border-token px-3 text-xs" onClick={() => setSoloMenuOpen((open) => !open)} type="button">{soloMenuOpen ? "Ocultar menú" : "Menú del juego"}</button>
              <button aria-expanded={soloTouchControlsOpen} className="min-h-9 rounded-lg border border-token px-3 text-xs sm:hidden" onClick={() => setSoloTouchControlsOpen((open) => !open)} type="button">{soloTouchControlsOpen ? "Ocultar controles táctiles" : "Controles táctiles"}</button>
            </div>}
          </div>}
          {phase === "ready" && soloView && soloMenuOpen && <nav aria-label="Game menu" className="mb-2 flex flex-wrap gap-2 rounded-xl border border-token bg-surface p-2">
            <a className="inline-flex min-h-10 items-center rounded-lg border border-token px-3 text-sm" href="/library">My Library</a>
            <button className="min-h-10 rounded-lg border border-token px-3 text-sm" onClick={stopGame} type="button">Stop player</button>
            <button className="min-h-10 rounded-lg border border-token px-3 text-sm" onClick={() => sendCommand("save")} type="button">Save state</button>
            <button className="min-h-10 rounded-lg border border-token px-3 text-sm" onClick={() => sendCommand("load")} type="button">Load state</button>
            <button className="min-h-10 rounded-lg border border-token px-3 text-sm" onClick={() => void toggleFullscreen()} type="button">{isFullscreen ? "Exit fullscreen" : "Fullscreen"}</button>
            <button className="min-h-10 rounded-lg border border-token px-3 text-sm" onClick={() => { setControlsOpen((open) => !open); sendCommand("settings"); }} type="button">Configure controls</button>
            <button className="min-h-10 rounded-lg border border-token px-3 text-sm" onClick={() => setDisplayMode("full")} type="button">Interfaz completa</button>
          </nav>}
          {phase === "ready" && !soloView && <div className="mb-2 flex flex-wrap gap-2" aria-label="Game actions">
            <button className="min-h-10 rounded-lg border border-token px-3 text-sm" onClick={() => { const next = !paused; sendCommand(next ? "pause" : "resume"); setPaused(next); }} type="button">{paused ? "Resume" : "Pause"}</button>
            <button className="min-h-10 rounded-lg border border-token px-3 text-sm" onClick={() => sendCommand("save")} type="button">Save state</button>
            <button className="min-h-10 rounded-lg border border-token px-3 text-sm" onClick={() => sendCommand("load")} type="button">Load state</button>
            <button className="min-h-10 rounded-lg border border-token px-3 text-sm" onClick={() => { if (window.confirm("Restart this game? The original Drive file will not change.")) sendCommand("restart"); }} type="button">Restart</button>
            <button className="min-h-10 rounded-lg border border-token px-3 text-sm" onClick={() => void toggleFullscreen()} type="button">{isFullscreen ? "Exit fullscreen" : "Fullscreen"}</button>
            <button className="min-h-10 rounded-lg border border-token px-3 text-sm" onClick={() => { setControlsOpen((open) => !open); sendCommand("settings"); }} type="button">Configure controls</button>
            <a className="inline-flex min-h-10 items-center rounded-lg border border-token px-3 text-sm" href="/library">My Library</a>
          </div>}
          {controlsOpen && phase === "ready" && <section className="mb-3 rounded-2xl border border-token bg-surface-soft p-4" aria-label="Configure controls">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><h3 className="font-semibold">Configure controls</h3><p className="text-xs text-muted">Choose an action, then press an unused key. Changes are saved on this device for your account and console.</p></div>
              <button className="min-h-9 rounded-lg border border-token px-3 text-xs" onClick={() => { setKeyConflict(null); setKeyCaptureAction(null); keyboardBindingsRef.current = defaultBindings; try { window.localStorage.setItem(keyStorageKey, JSON.stringify(defaultBindings)); window.dispatchEvent(new Event("pixzer-control-preferences")); } catch { setKeyConflict("This browser could not save the control preference locally."); } }} type="button">Restore defaults</button>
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
            <button className="mt-3 min-h-9 rounded-lg border border-token px-3 text-xs" onClick={() => sendCommand("settings")} type="button">Open EmulatorJS gamepad settings</button>
          </section>}
          <div data-console-shell={soloView ? "solo" : consoleId} className={`overflow-hidden ${soloView ? "rounded-lg border-0 bg-transparent p-0 shadow-none" : isHandheld ? consoleId === "gbc" ? "rounded-[2.8rem] border border-[#49496c] bg-[#777b99] px-4 pb-5 pt-5 shadow-[0_22px_55px_-24px_rgba(0,0,0,.65)] dark:border-[#77728f] dark:bg-[#464459] sm:px-8 sm:pb-8" : "rounded-[2.8rem] border border-black/25 bg-[#d3d4ce] px-4 pb-5 pt-5 shadow-[0_22px_55px_-24px_rgba(0,0,0,.65)] dark:bg-[#292929] sm:px-8 sm:pb-8" : consoleId === "gba" ? "rounded-[2.5rem] border border-black/20 bg-[#4b5666] p-4 shadow-[0_22px_55px_-24px_rgba(0,0,0,.7)] sm:p-7" : consoleId === "n64" ? "rounded-[2rem] border border-[#161616] bg-[#242424] p-3 shadow-xl sm:p-5" : "rounded-[2rem] border border-token bg-surface-soft p-3 shadow-xl sm:p-5"}`}>
            {!soloView && <div aria-hidden="true" className={`mb-3 flex items-center justify-between px-2 text-[10px] font-semibold tracking-[.24em] ${consoleId === "n64" ? "text-white/75" : "text-[#42443f] dark:text-[#d8d8d2]"}`}><span>PIXZER</span><span>{deviceName[consoleId]}</span></div>}
            <div data-console-screen={consoleId} className={`${soloView ? "" : isHandheld ? "mx-auto max-w-[22rem] rounded-[1.2rem] border-[8px] border-[#43453f] bg-black p-1.5 shadow-inner sm:border-[10px]" : consoleId === "gba" ? "mx-auto max-w-[44rem] rounded-[1.2rem] border-[8px] border-[#252b35] bg-black p-1.5 shadow-inner sm:border-[10px]" : consoleId === "nds" ? "mx-auto max-w-[34rem] rounded-[1rem] border-[7px] border-[#343434] bg-black p-1 shadow-inner sm:border-[9px]" : "mx-auto max-w-[58rem] rounded-xl border border-white/10 bg-black p-2 shadow-2xl sm:p-4"}`}>
              <iframe
                allow="autoplay; fullscreen; gamepad; screen-wake-lock"
                allowFullScreen
                className="mx-auto block h-auto w-full border-0 bg-black"
                key={frameNonce}
                onLoad={onFrameLoad}
                ref={frameRef}
                referrerPolicy="origin"
                sandbox="allow-scripts allow-same-origin allow-pointer-lock allow-downloads"
                src={`${playerOrigin}/player-frame.html`}
                style={{
                  aspectRatio: displayRatio[consoleId],
                  imageRendering: "pixelated",
                  maxWidth: consoleId === "nds"
                    ? `min(100%, ${soloView ? "54.67vh" : "44vh"})`
                    : consoleId === "n64"
                      ? `min(100%, ${soloView ? "109vh" : "88vh"})`
                      : undefined,
                }}
                title={`${coreConfig.systemName} game ${title}`}
              />
            </div>
            {phase === "ready" && <div className={`${soloView ? soloTouchControlsOpen ? "flex sm:hidden" : "hidden" : "flex"} mt-4 flex-wrap items-center justify-between gap-4 rounded-2xl border border-black/10 bg-[#c6c8c1] p-3 dark:border-white/10 dark:bg-[#181818] sm:p-5 ${consoleId === "n64" ? "mx-auto max-w-4xl rounded-[2.4rem] bg-[#e6e4dc] dark:bg-[#333]" : ""}`}>
              <DPad bindings={keyboardBindings} onInput={sendAction} />
              <div className="order-3 flex min-w-full flex-1 justify-center gap-3 sm:order-2 sm:min-w-0">
                {controlActions.filter((action) => ["select", "start"].includes(action.id)).map((action) => <ControlButton action={action} binding={keyboardBindings[action.id]} key={action.id} onInput={sendAction} small />)}
              </div>
              <div className="order-2 flex flex-wrap items-center justify-center gap-3 sm:order-3">
                {controlActions.filter((action) => ["a", "b", "x", "y", "l", "r", "z"].includes(action.id)).map((action) => <ControlButton action={action} binding={keyboardBindings[action.id]} key={action.id} onInput={sendAction} />)}
              </div>
              {consoleId === "n64" && <><AnalogStick bindings={keyboardBindings} onInput={sendInput} /><N64CButtons actions={controlActions} bindings={keyboardBindings} onInput={sendAction} /></>}
            </div>}
            {phase === "ready" && !soloView && <p className="mt-3 text-center text-xs text-muted">{deviceName[consoleId]} · hold controls for continuous input</p>}
            {phase === "ready" && soloView && <p className="sr-only" aria-live="polite">Solo game view. Keyboard and physical controller inputs remain enabled.</p>}
          </div>
          {phase === "ready" && soloView && notice && <p className="mt-2 text-center text-xs text-muted" role="status">{saveBusy ? "Saving locally… " : ""}{notice}</p>}
        </div>
      )}
      {!soloView && <p className="text-xs leading-5 text-subtle">
        ROM bytes load through pixzer&apos;s authenticated, integrity-checked
        download route and are passed only to this cross-origin browser frame.
        Emulator assets are served from pixzer&apos;s separate player origin.
        Saves remain in this device&apos;s account partition and are separated
        by game checksum, core, version, and save type.
      </p>}
    </section>
  );
}
