"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createIndexedDbOfflineRepository } from "@/features/offline/storage/indexeddb-repository";
import { sha256Blob, verifyBlobSha256 } from "@/features/offline/checksum";
import type { SaveArtifactKind, SaveVersionRecord } from "@/features/offline/contracts";
import { NDS_PLAYER_MAX_ROM_BYTES, NDS_PLAYER_MAX_SAVE_BYTES, parseNdsFrameMessage, resolveNdsPlayerOrigin } from "@/features/emulator/nds-player-protocol.mjs";

const PLAYER_CORE_VERSION = "4.2.3";
const PLAYER_CORE = "desmume2015";
const MAX_DS_FIRMWARE_BYTES = 1024 * 1024;
type PlayerCore = typeof PLAYER_CORE | "melonds";

type Props = {
  playerOrigin: string;
  gameId: string;
  userId: string;
  title: string;
  fileName: string;
  sizeBytes: number;
};

type FirmwareFiles = { bios7: File | null; bios9: File | null; firmware: File | null };
type LaunchMessage = {
  type: "pixzer-launch";
  nonce: string;
  sourceOrigin: string;
  core: PlayerCore;
  title: string;
  rom: Blob;
  initialState?: Blob;
  initialBattery?: Blob;
  firmware?: { bios7: File; bios9: File; firmware: File };
};

function bytesForMessage(value: Uint8Array | ArrayBuffer): Uint8Array {
  return value instanceof Uint8Array ? value.slice() : new Uint8Array(value.slice(0));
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
  if (message === "firmware-required") return "melonDS needs your own legally obtained bios7.bin, bios9.bin and firmware.bin files. They stay in this browser session and are not uploaded to pixzer.";
  if (message === "firmware-invalid") return "One of the supplied firmware files is empty or larger than 1 MiB.";
  if (message === "rom-load-failed") return "The stored game could not be loaded or its size did not match the library record.";
  if (message === "core-load-failed") return "The pinned emulator assets could not be loaded. Check your connection and retry.";
  if (message === "unsupported-browser") return "This browser does not provide the APIs needed to play Nintendo DS games.";
  return "The emulator could not start this game. The original Drive file was not changed.";
}

function storedError(error: unknown): string {
  if (error instanceof Error && /quota/i.test(error.message)) return "Browser storage is full. The game may still play for this session, but this device cannot keep an offline copy or save.";
  return "This device could not keep the offline game/save. You can retry, or continue for this session without persistent local saves.";
}

export function NdsPlayer({ playerOrigin: configuredPlayerOrigin, gameId, userId, title, fileName, sizeBytes }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const romShaRef = useRef<string | null>(null);
  const nonceRef = useRef("");
  const launchRef = useRef<LaunchMessage | null>(null);
  const [core, setCore] = useState<PlayerCore>(PLAYER_CORE);
  const [firmware, setFirmware] = useState<FirmwareFiles>({ bios7: null, bios9: null, firmware: null });
  const [phase, setPhase] = useState<"idle" | "downloading" | "launching" | "loading" | "ready" | "error">("idle");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saveBusy, setSaveBusy] = useState(false);
  const [storageOk, setStorageOk] = useState(true);

  const playerOrigin = resolveNdsPlayerOrigin(configuredPlayerOrigin, typeof window === "undefined" ? "" : window.location.origin) ?? "";

  const [repository] = useState(() => createIndexedDbOfflineRepository());

  const postToFrame = useCallback((message: Record<string, unknown>) => {
    if (playerOrigin) frameRef.current?.contentWindow?.postMessage({ ...message, nonce: nonceRef.current }, playerOrigin);
  }, [playerOrigin]);

  const saveLocal = useCallback((kind: SaveArtifactKind, raw: Uint8Array | ArrayBuffer) => {
    const payload = toBlob(raw);
    if (payload.size <= 0 || payload.size > NDS_PLAYER_MAX_SAVE_BYTES || !romShaRef.current) return;
    saveQueueRef.current = saveQueueRef.current.then(async () => {
      setSaveBusy(true);
      const romSha256 = romShaRef.current;
      if (!romSha256) throw new Error("rom-hash-unavailable");
      const repo = repository;
      const scope = { userId };
      const previousHead = await repo.getSaveHead(scope, gameId, kind, "primary");
      const previous: SaveVersionRecord | null = previousHead ? await repo.getSaveVersion(scope, previousHead.versionId) : null;
      if (previous && (previous.romSha256 !== romSha256 || previous.emulator.coreId !== core)) {
        throw new Error("save-compatibility-mismatch");
      }
      const payloadSha256 = await sha256Blob(payload);
      const now = Date.now();
      const versionId = id();
      const deviceKey = "pixzer-local-device-id-v1";
      let deviceId = "";
      try {
        deviceId = localStorage.getItem(deviceKey) ?? "";
        if (!deviceId) { deviceId = id(); localStorage.setItem(deviceKey, deviceId); }
      } catch { deviceId = id(); }
      const configurationSha256 = await sha256Blob(new Blob([JSON.stringify({ core, version: PLAYER_CORE_VERSION, screens: "stacked" })]));
      const version: SaveVersionRecord = {
        userId, gameId, romSha256, versionId,
        parentRevision: previous?.cloudRevision ?? null, cloudRevision: null,
        kind, slotId: "primary", payload, payloadSha256, sizeBytes: payload.size,
        emulator: { emulatorId: "emulatorjs", emulatorVersion: PLAYER_CORE_VERSION, coreId: core, coreVersion: PLAYER_CORE_VERSION, configurationSha256 },
        deviceId, localRevision: (previous?.localRevision ?? 0) + 1, status: "pending", createdAt: now,
      };
      const operation = {
        userId, operationId: id(), idempotencyKey: id(), versionId, gameId,
        expectedParentRevision: version.parentRevision, status: "pending" as const,
        attempts: 0, nextAttemptAt: 0, lastErrorCode: null, createdAt: now,
      };
      await repo.writeLocalSave(scope, version, operation);
      setStorageOk(true);
      setNotice(kind === "state" ? "Save state saved on this device." : "Battery save saved on this device.");
    }).catch((caught: unknown) => {
      setStorageOk(false);
      setNotice(caught instanceof Error && caught.message === "save-compatibility-mismatch"
        ? "An older local save belongs to different game bytes or an incompatible core, so it was kept untouched."
        : storedError(caught));
    }).finally(() => setSaveBusy(false));
  }, [core, gameId, repository, userId]);

  const loadLocalSave = useCallback(async (kind: SaveArtifactKind): Promise<Blob | null> => {
    const repo = repository;
    const romSha = romShaRef.current;
    if (!repo || !romSha) return null;
    const head = await repo.getSaveHead({ userId }, gameId, kind, "primary");
    const version = head ? await repo.getSaveVersion({ userId }, head.versionId) : null;
    if (!version || version.romSha256 !== romSha || version.emulator.coreId !== core || version.emulator.coreVersion !== PLAYER_CORE_VERSION) return null;
    if (version.payload.size !== version.sizeBytes || !(await verifyBlobSha256(version.payload, version.payloadSha256))) return null;
    return version.payload;
  }, [core, gameId, repository, userId]);

  useEffect(() => {
    function onMessage(event: MessageEvent<unknown>) {
      const frameWindow = frameRef.current?.contentWindow;
      if (!frameWindow || event.source !== frameWindow || event.origin !== playerOrigin) return;
      const message = parseNdsFrameMessage(event.data, nonceRef.current);
      if (!message) return;
      if (message.type === "status") {
        if (message.status === "ready") { setPhase("ready"); setError(null); }
        else if (message.status === "loading") setPhase("loading");
        else { setPhase("error"); setError(safeError(message.errorCode)); }
      } else if (message.type === "save-state") {
        saveLocal("state", message.payload);
      } else if (message.type === "save-battery") {
        saveLocal("battery", message.payload);
      } else if (message.type === "request-load-state" || message.type === "request-load-battery") {
        const kind = message.type === "request-load-state" ? "state" : "battery";
        void loadLocalSave(kind).then(async (payload) => {
          if (!payload) { setNotice("No compatible local save exists for this exact game and emulator core."); return; }
          const value = new Uint8Array(await payload.arrayBuffer());
          postToFrame({ type: kind === "state" ? "pixzer-load-state" : "pixzer-load-battery", payload: value });
          setNotice(`Local ${kind} save loaded.`);
        }).catch((caught: unknown) => setNotice(storedError(caught)));
      } else if (message.type === "frame-exit") {
        setPhase("idle");
        setNotice("Player closed. Local saves remain on this device.");
      }
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [loadLocalSave, playerOrigin, postToFrame, saveLocal]);

  useEffect(() => () => {
    abortRef.current?.abort();
    repository.close();
  }, [repository]);

  async function startGame() {
    if (phase === "downloading" || phase === "launching" || phase === "loading") return;
    if (!playerOrigin) {
      setPhase("error");
      setError("A separate, trusted player origin is not configured. The emulator was not started.");
      return;
    }
    if (!Number.isSafeInteger(sizeBytes) || sizeBytes <= 0 || sizeBytes > NDS_PLAYER_MAX_ROM_BYTES) {
      setPhase("error"); setError("This game is larger than the browser player limit of 256 MiB."); return;
    }
    if (core === "melonds" && (!firmware.bios7 || !firmware.bios9 || !firmware.firmware)) {
      setPhase("error"); setError(safeError("firmware-required")); return;
    }
    if (core === "melonds" && [firmware.bios7, firmware.bios9, firmware.firmware].some((file) => !file || file.size <= 0 || file.size > MAX_DS_FIRMWARE_BYTES)) {
      setPhase("error"); setError(safeError("firmware-invalid")); return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setError(null); setNotice(null); setProgress(0); setPhase("downloading");
    try {
      const response = await fetch(`/api/games/${encodeURIComponent(gameId)}/download`, {
        credentials: "same-origin", cache: "no-store", signal: controller.signal,
      });
      if (!response.ok || !response.body) throw new Error("rom-load-failed");
      const declared = response.headers.get("content-length");
      if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) !== sizeBytes)) throw new Error("rom-load-failed");
      const reader = response.body.getReader();
      const chunks: ArrayBuffer[] = [];
      let received = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        received += value.byteLength;
        if (received > sizeBytes || received > NDS_PLAYER_MAX_ROM_BYTES) {
          await reader.cancel().catch(() => undefined);
          throw new Error("rom-load-failed");
        }
        const copy = new ArrayBuffer(value.byteLength);
        new Uint8Array(copy).set(value);
        chunks.push(copy);
        setProgress(Math.min(0.99, received / sizeBytes));
      }
      if (received !== sizeBytes) throw new Error("rom-load-failed");
      const rom = new Blob(chunks, { type: "application/octet-stream" });
      if (rom.size !== sizeBytes) throw new Error("rom-load-failed");
      const romSha256 = await sha256Blob(rom);
      romShaRef.current = romSha256;
      setProgress(1);

      let initialState: Blob | null = null;
      let initialBattery: Blob | null = null;
      const repo = repository;
      try {
        const timestamp = Date.now();
        await repo.putVerifiedGame({ userId }, {
          userId, gameId, title, fileName, consoleId: "nds", romSha256, sizeBytes,
          rom, cachedAt: timestamp, verifiedAt: timestamp,
        });
        initialState = await loadLocalSave("state");
        initialBattery = await loadLocalSave("battery");
        setStorageOk(true);
        if (initialState || initialBattery) setNotice("A compatible save from this device is ready to restore.");
        else setNotice("Verified game cached on this device. ROM bytes remain in this browser and are not sent to the emulator CDN.");
      } catch (storageFailure) {
        setStorageOk(false);
        setNotice(storedError(storageFailure));
      }

      const nonce = id();
      nonceRef.current = nonce;
      launchRef.current = {
        type: "pixzer-launch", nonce, sourceOrigin: window.location.origin,
        core, title, rom,
        ...(initialState ? { initialState } : {}),
        ...(initialBattery ? { initialBattery } : {}),
        ...(core === "melonds" && firmware.bios7 && firmware.bios9 && firmware.firmware
          ? { firmware: { bios7: firmware.bios7, bios9: firmware.bios9, firmware: firmware.firmware } }
          : {}),
      };
      setPhase("launching");
    } catch (caught) {
      if (controller.signal.aborted) return;
      setPhase("error");
      setError(caught instanceof Error && caught.message === "rom-load-failed"
        ? safeError("rom-load-failed")
        : "The authenticated download or integrity check failed. pixzer did not start the game with incomplete bytes.");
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
      else setNotice("Fullscreen is not available in this browser. The player remains responsive.");
    } catch { setNotice("Fullscreen was blocked by this browser; the player remains responsive."); }
  }

  function updateFirmware(kind: keyof FirmwareFiles, file: File | null) {
    setFirmware((current) => ({ ...current, [kind]: file }));
    setError(null);
  }

  const isBusy = phase === "downloading" || phase === "launching" || phase === "loading";
  return <section className="space-y-4" aria-labelledby="nds-player-heading">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <p className="text-xs font-bold uppercase tracking-[.2em] text-accent">Nintendo DS · browser preview</p>
        <h2 className="mt-1 break-words text-xl font-semibold" id="nds-player-heading">{title}</h2>
        <p className="mt-1 break-all text-xs text-muted">Original file: {fileName} · {(sizeBytes / 1_000_000).toFixed(1)} MB</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {phase === "ready" && <button className="min-h-10 rounded-lg border border-token px-3 text-sm" onClick={() => void toggleFullscreen()} type="button">Fullscreen</button>}
        {phase !== "idle" && <button className="min-h-10 rounded-lg border border-token px-3 text-sm" onClick={stopGame} type="button">Stop</button>}
      </div>
    </div>

    <div className="rounded-2xl border border-token bg-surface-soft p-4">
      <label className="block text-sm font-medium" htmlFor="nds-core">Emulator core</label>
      <select className="mt-2 min-h-11 w-full max-w-md rounded-lg border border-token bg-background px-3 text-sm" id="nds-core" onChange={(event) => setCore(event.currentTarget.value as PlayerCore)} value={core}>
        <option value="desmume2015">DeSmuME 2015 · starts without BIOS files</option>
        <option value="melonds">melonDS · requires your own BIOS and firmware</option>
      </select>
      {core === "melonds" && <div className="mt-4 grid gap-3 sm:grid-cols-3">
        {([["bios7", "bios7.bin"], ["bios9", "bios9.bin"], ["firmware", "firmware.bin"]] as const).map(([key, label]) => <label className="block text-xs text-muted" key={key}>{label}<input accept=".bin,application/octet-stream" className="mt-1 block w-full text-xs" onChange={(event) => updateFirmware(key, event.currentTarget.files?.[0] ?? null)} type="file" /></label>)}
        <p className="text-xs leading-5 text-muted sm:col-span-3">Select only firmware you are legally entitled to use. These files stay in memory in this tab, are not added to the ROM library, are not persisted, and are never sent to pixzer&apos;s server. DeSmuME 2015 remains the default and does not need them.</p>
      </div>}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button className="min-h-11 rounded-lg bg-accent px-4 text-sm font-semibold text-[var(--accent-contrast)] disabled:opacity-50" disabled={isBusy} onClick={() => void startGame()} type="button">{phase === "downloading" ? "Downloading…" : phase === "loading" || phase === "launching" ? "Starting…" : phase === "ready" ? "Restart game" : "Play"}</button>
        {phase === "downloading" && <span className="text-xs text-muted">Verified download: {Math.round(progress * 100)}%</span>}
        {phase === "loading" && <span className="text-xs text-muted">Loading the pinned DS core…</span>}
        {phase === "ready" && <span className="text-xs text-muted">Game running. Click/tap the play area once if audio is blocked.</span>}
      </div>
      {phase === "downloading" && <progress aria-label="Verified game download" className="mt-3 block h-2 w-full accent-[var(--accent)]" max={1} value={progress} />}
      {error && <p className="mt-3 text-sm text-accent" role="alert">{error}</p>}
      {notice && <p className="mt-3 text-xs leading-5 text-muted" role="status">{saveBusy ? "Saving locally… " : ""}{notice}</p>}
      {!storageOk && <p className="mt-2 text-xs text-accent">Persistent local save support is unavailable; no cloud save sync is configured.</p>}
    </div>

    {(phase === "launching" || phase === "loading" || phase === "ready") && <div className="overflow-hidden rounded-2xl border border-token bg-black" ref={containerRef}>
      <iframe
        allow="fullscreen; gamepad; screen-wake-lock"
        allowFullScreen
        className="block h-[min(78vh,900px)] min-h-[420px] w-full border-0 sm:min-h-[560px]"
        key={nonceRef.current}
        onLoad={onFrameLoad}
        ref={frameRef}
        referrerPolicy="origin"
        sandbox="allow-scripts allow-same-origin allow-pointer-lock allow-downloads"
        src={`${playerOrigin}/emulator/nds-frame.html`}
        title={`Nintendo DS game ${title}`}
      />
    </div>}
    <p className="text-xs leading-5 text-subtle">ROM bytes load through pixzer&apos;s authenticated Drive download route and are passed only to this cross-origin sandboxed browser frame. This preview uses EmulatorJS 4.2.3 and DeSmuME 2015; it does not sync saves to Drive.</p>
  </section>;
}
