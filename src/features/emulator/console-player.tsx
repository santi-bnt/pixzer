"use client";

import { useCallback, useEffect, useRef, useState } from "react";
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
  initialState?: Blob;
  initialBattery?: Blob;
};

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
  const coreConfig = PLAYER_CORES[consoleId];
  const core = coreConfig.core;
  const controlScheme = coreConfig.controlScheme;
  const [phase, setPhase] = useState<
    "idle" | "downloading" | "launching" | "loading" | "ready" | "error"
  >("idle");
  const [frameNonce, setFrameNonce] = useState("");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saveBusy, setSaveBusy] = useState(false);
  const [storageOk, setStorageOk] = useState(true);

  const playerOrigin =
    resolvePlayerOrigin(
      configuredPlayerOrigin,
      typeof window === "undefined" ? "" : window.location.origin,
    ) ?? "";

  const [repository] = useState(() => createIndexedDbOfflineRepository());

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
      if (message.type === "status") {
        if (message.status === "ready") {
          setPhase("ready");
          setError(null);
        } else if (message.status === "loading") setPhase("loading");
        else {
          setPhase("error");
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
        setPhase("idle");
        setNotice("Player closed. Local saves remain on this device.");
      }
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [loadLocalSave, playerOrigin, postToFrame, saveLocal]);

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
      setPhase("error");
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
      setPhase("error");
      setError("This game is larger than the browser player limit of 256 MiB.");
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setError(null);
    setNotice(null);
    setProgress(0);
    setPhase("downloading");
    try {
      const response = await fetch(
        `/api/games/${encodeURIComponent(gameId)}/download`,
        {
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        },
      );
      if (!response.ok || !response.body) throw new Error("rom-load-failed");
      const rom = await readExactRomBlob(
        response,
        sizeBytes,
        PLAYER_MAX_ROM_BYTES,
        setProgress,
      );
      const romSha256 = await sha256Blob(rom);
      romShaRef.current = romSha256;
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
        if (initialState || initialBattery)
          setNotice("A compatible save from this device is ready to restore.");
        else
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
        ...(initialState ? { initialState } : {}),
        ...(initialBattery ? { initialBattery } : {}),
      };
      setPhase("launching");
    } catch (caught) {
      if (controller.signal.aborted) return;
      setPhase("error");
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
    frame.postMessage(launch, playerOrigin);
    launchRef.current = null;
    setPhase("loading");
  }

  function stopGame() {
    abortRef.current?.abort();
    launchRef.current = null;
    frameRef.current?.remove();
    setPhase("idle");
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
  return (
    <section className="space-y-4" aria-labelledby="console-player-heading">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-[.2em] text-accent">
            {coreConfig.systemName} Â· browser preview
          </p>
          <h2
            className="mt-1 break-words text-xl font-semibold"
            id="console-player-heading"
          >
            {title}
          </h2>
          <p className="mt-1 break-all text-xs text-muted">
            Original file: {fileName} Â· {(sizeBytes / 1_000_000).toFixed(1)} MB
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {phase === "ready" && (
            <button
              className="min-h-10 rounded-lg border border-token px-3 text-sm"
              onClick={() => void toggleFullscreen()}
              type="button"
            >
              Fullscreen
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
      </div>

      <div className="rounded-2xl border border-token bg-surface-soft p-4">
        <p className="text-sm font-medium">Emulator core</p>
        <p className="mt-2 text-xs text-muted">
          Pinned {coreConfig.displayName} core Â· experimental and not yet
          validated for this console. pixzer does not distribute BIOS or
          firmware.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            className="min-h-11 rounded-lg bg-accent px-4 text-sm font-semibold text-[var(--accent-contrast)] disabled:opacity-50"
            disabled={isBusy}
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
              Emulator loaded. Click or tap the play area to start audio and
              begin the game.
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
      </div>

      {(phase === "launching" || phase === "loading" || phase === "ready") && (
        <div
          className="overflow-hidden rounded-2xl border border-token bg-black"
          ref={containerRef}
        >
          <iframe
            allow="autoplay; fullscreen; gamepad; screen-wake-lock"
            allowFullScreen
            className="block h-[min(78vh,900px)] min-h-[420px] w-full border-0 sm:min-h-[560px]"
            key={frameNonce}
            onLoad={onFrameLoad}
            ref={frameRef}
            referrerPolicy="origin"
            sandbox="allow-scripts allow-same-origin allow-pointer-lock allow-downloads"
            src={`${playerOrigin}/player-frame.html`}
            title={`${coreConfig.systemName} game ${title}`}
          />
        </div>
      )}
      <p className="text-xs leading-5 text-subtle">
        ROM bytes load through pixzer&apos;s authenticated, integrity-checked
        download route and are passed only to this cross-origin browser frame.
        Emulator assets are served from pixzer&apos;s separate player origin.
        Saves remain in this device&apos;s account partition and are separated
        by game checksum, core, version, and save type.
      </p>
    </section>
  );
}
