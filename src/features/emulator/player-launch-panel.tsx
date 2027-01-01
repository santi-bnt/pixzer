import Image from "next/image";
import { useState } from "react";
import type { ConsoleId } from "@/features/player/contracts";
import {
  formatPlayerFileSize,
  getPlayerLaunchCopy,
} from "@/features/emulator/player-launch-presentation.mjs";

const consoleArtwork: Record<ConsoleId, string> = {
  gb: "/console-hardware/game-boy.webp",
  gbc: "/console-hardware/game-boy-color.webp",
  gba: "/console-hardware/game-boy-advance.webp",
  nds: "/console-hardware/nintendo-ds.webp",
  n64: "/console-hardware/nintendo-64.webp",
};

type PlayerLaunchPanelProps = {
  title: string;
  fileName: string;
  sizeBytes: number;
  consoleId: ConsoleId;
  consoleName: string;
  coreName: string;
  coverImageId: string | null;
  phase: string;
  progress: number;
  error: string | null;
  technicalError: string | null;
  sameBoyDiagnostic: { lastCompletedStage: string; elapsedMs: number; failedStage?: string; internalError?: string; events: { label: string; event: string; elapsedMs: number; durationMs?: number; internalError?: string }[] } | null;
  notice: string | null;
  saveBusy: boolean;
  storageOk: boolean;
  playerOriginConfigured: boolean;
  playDisabled: boolean;
  onPlay: () => void;
};

export function PlayerLaunchPanel({
  title,
  fileName,
  sizeBytes,
  consoleId,
  consoleName,
  coreName,
  coverImageId,
  phase,
  progress,
  error,
  technicalError,
  sameBoyDiagnostic,
  notice,
  saveBusy,
  storageOk,
  playerOriginConfigured,
  playDisabled,
  onPlay,
}: PlayerLaunchPanelProps) {
  const [copyMessage, setCopyMessage] = useState<string | null>(null);
  const status = getPlayerLaunchCopy(phase);
  const isBusy = ["downloading", "verifying", "launching", "loading"].includes(phase);
  const coverSrc = coverImageId
    ? `https://images.igdb.com/igdb/image/upload/t_cover_big_2x/${coverImageId}.jpg`
    : consoleArtwork[consoleId];

  async function copyDiagnostics() {
    const diagnosticLines = [
      "pixzer emulator diagnostics",
      `Phase: ${phase}`,
      technicalError ? `Technical detail: ${technicalError}` : null,
      sameBoyDiagnostic ? `Last completed stage: ${sameBoyDiagnostic.lastCompletedStage}` : null,
      sameBoyDiagnostic ? `Elapsed: ${sameBoyDiagnostic.elapsedMs} ms` : null,
      sameBoyDiagnostic?.failedStage ? `Failed stage: ${sameBoyDiagnostic.failedStage}` : null,
      sameBoyDiagnostic?.internalError ? `Internal error: ${sameBoyDiagnostic.internalError}` : null,
      ...(sameBoyDiagnostic?.events.map((event) => `${event.label}: ${event.event} at ${event.elapsedMs} ms${event.durationMs === undefined ? "" : ` (${event.durationMs} ms)`}${event.internalError ? `; ${event.internalError}` : ""}`) ?? []),
    ].filter((line): line is string => line !== null);
    const text = diagnosticLines.join("\n");
    try {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard-api-unavailable");
      await navigator.clipboard.writeText(text);
      setCopyMessage("Diagnostics copied.");
    } catch {
      const field = document.createElement("textarea");
      field.value = text;
      field.readOnly = true;
      field.setAttribute("aria-hidden", "true");
      field.style.position = "fixed";
      field.style.inset = "0 auto auto 0";
      field.style.opacity = "0";
      document.body.append(field);
      field.focus();
      field.select();
      const copied = document.execCommand("copy");
      field.remove();
      setCopyMessage(copied ? "Diagnostics copied." : "Select the diagnostic text and copy it.");
    }
  }

  return (
    <section
      aria-labelledby="console-player-heading"
      className="player-launch-panel relative isolate mx-auto w-full max-w-5xl overflow-hidden rounded-3xl border border-token bg-surface p-4 shadow-lg sm:p-6 lg:p-7"
      data-error-panel={phase === "error" ? "true" : undefined}
      data-testid="player-launch-panel"
    >
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_85%_0%,var(--accent-soft),transparent_48%)]" />
      <nav aria-label="Player navigation" className="player-launch-nav flex items-center justify-between gap-3">
        <a className="inline-flex min-h-10 items-center gap-2 rounded-xl px-2 text-sm font-medium text-muted transition hover:bg-surface-soft hover:text-text" href="/library">
          <span aria-hidden="true">←</span>
          My Library
        </a>
        <a className="inline-flex min-h-10 items-center rounded-xl px-3 text-sm font-medium text-muted transition hover:bg-surface-soft hover:text-text" href="/settings">
          Controls &amp; settings
        </a>
      </nav>

      <div className="player-launch-hero mt-4 grid items-start gap-4 sm:mt-6 sm:grid-cols-[minmax(0,1fr)_8.5rem] sm:items-center sm:gap-6 lg:grid-cols-[minmax(0,1fr)_10rem]">
        <div className="flex min-w-0 items-start gap-4 sm:gap-5">
          <figure className="player-launch-art relative aspect-[2/3] w-[4.75rem] shrink-0 overflow-hidden rounded-2xl border border-token bg-surface-soft shadow-md sm:w-28 lg:w-32">
            <Image
              alt={coverImageId ? `${title} cover` : `${consoleName} artwork`}
              className={coverImageId ? "object-cover" : "object-contain p-2"}
              fill
              priority
              sizes="(max-width: 639px) 76px, 128px"
              src={coverSrc}
            />
          </figure>

          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-bold uppercase tracking-[.18em] text-accent">
              {consoleName}
            </p>
            <h1 className="player-launch-title mt-1 break-words text-balance text-2xl font-semibold tracking-tight text-text sm:text-3xl" id="console-player-heading">
              {title}
            </h1>
            <div className="mt-3 flex flex-wrap gap-2 text-xs font-medium">
              <span className="pill rounded-full px-2.5 py-1">{formatPlayerFileSize(sizeBytes)}</span>
              <span className="pill rounded-full px-2.5 py-1">Private library</span>
            </div>
          </div>
        </div>

        <div className="hidden justify-self-center sm:block">
          <span className="player-launch-play-mark grid size-24 place-items-center rounded-full border border-token bg-surface-soft text-accent shadow-sm lg:size-28">
            <svg aria-hidden="true" className="size-10 translate-x-0.5" fill="currentColor" viewBox="0 0 24 24">
              <path d="M8 5.7c0-.8.9-1.3 1.6-.9l9.1 5.3a1 1 0 0 1 0 1.8l-9.1 5.3c-.7.4-1.6-.1-1.6-.9V5.7Z" />
            </svg>
          </span>
        </div>
      </div>

      <div className="player-launch-status mt-5 grid gap-4 border-t border-token pt-4 sm:mt-6 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end sm:pt-5">
        <div aria-live="polite" className="min-w-0" role={phase === "error" ? "alert" : "status"}>
          <p className="text-base font-semibold text-text">{status.title}</p>
          <p className="mt-1 max-w-2xl text-sm leading-5 text-muted">{status.detail}</p>
          {error && (
            <p className="mt-3 select-text rounded-xl border border-[color-mix(in_srgb,var(--accent)_30%,transparent)] bg-[color-mix(in_srgb,var(--accent)_8%,transparent)] px-3 py-2.5 text-sm font-medium text-text">
              {error}
            </p>
          )}
          {notice && (
            <p className="mt-3 text-sm text-muted">{saveBusy ? "Saving locally… " : ""}{notice}</p>
          )}
          {!storageOk && (
            <p className="mt-2 text-xs font-medium text-accent">
              This device cannot currently keep a persistent local save.
            </p>
          )}
        </div>

        <div className="grid gap-2 sm:min-w-36">
        <button
          className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-accent px-6 text-sm font-semibold text-[var(--accent-contrast)] shadow-md transition-[transform,background-color,box-shadow] duration-150 hover:-translate-y-0.5 hover:bg-[var(--accent-hover)] hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-65 sm:min-w-36 sm:w-auto"
          disabled={playDisabled}
          onClick={onPlay}
          type="button"
        >
          {isBusy && <span aria-hidden="true" className="size-4 animate-spin rounded-full border-2 border-current border-r-transparent" />}
          {phase === "downloading"
            ? "Downloading…"
            : phase === "verifying"
              ? "Verifying…"
              : phase === "launching" || phase === "loading"
                ? "Starting…"
                : phase === "error"
                  ? "Try again"
                  : "Play"}
        </button>
          {phase === "error" && <button
            aria-label="Copy diagnostics"
            className="inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-token px-4 text-sm font-semibold text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
            onClick={() => void copyDiagnostics()}
            type="button"
          >Copy diagnostics</button>}
          {copyMessage && <p className="text-center text-xs text-muted" role="status">{copyMessage}</p>}
        </div>
      </div>

      {isBusy && (
        <div className="mt-4 space-y-2">
          <div className="flex items-center justify-between gap-3 text-xs text-muted">
            <span>{phase === "downloading" ? "Authenticated download" : phase === "verifying" ? "Integrity check" : "Player startup"}</span>
            {phase === "downloading" && <span>{Math.round(progress * 100)}%</span>}
          </div>
          <progress
            aria-label={phase === "downloading" ? "Game download progress" : "Player startup progress"}
            className="block h-2 w-full overflow-hidden rounded-full accent-[var(--accent)]"
            max={1}
            value={phase === "downloading" ? progress : undefined}
          />
        </div>
      )}

      <details className="player-launch-details group mt-4 rounded-2xl border border-token bg-surface-soft/60 px-3 sm:mt-5" data-testid="player-technical-details">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-xs font-semibold text-muted [&::-webkit-details-marker]:hidden">
          <span>Technical details</span>
          <span aria-hidden="true" className="text-accent transition-transform group-open:rotate-180">⌄</span>
        </summary>
        <div className="select-text space-y-2 border-t border-token py-3 text-xs leading-5 text-muted">
          <p>Core: {coreName}. ROM size: {formatPlayerFileSize(sizeBytes)}.</p>
          <p>Player origin: {playerOriginConfigured ? "configured" : "not configured for this Preview"}.</p>
          <p>Storage: authenticated Google Drive download; saves stay in this browser’s local account partition.</p>
          <p className="break-all">Source file: {fileName}</p>
          {technicalError && <p className="rounded-lg bg-surface px-2.5 py-2 font-mono text-[11px] text-text">{technicalError}</p>}
          {sameBoyDiagnostic && <section aria-label="SameBoy startup diagnostic" className="space-y-1 rounded-lg border border-token bg-surface px-2.5 py-2" data-testid="sameboy-startup-diagnostic">
            <p><span className="font-semibold text-text">Última etapa completada:</span> {sameBoyDiagnostic.lastCompletedStage}</p>
            <p><span className="font-semibold text-text">Tiempo transcurrido:</span> {sameBoyDiagnostic.elapsedMs} ms</p>
            {sameBoyDiagnostic.failedStage && <p><span className="font-semibold text-text">Etapa fallida:</span> {sameBoyDiagnostic.failedStage}</p>}
            {sameBoyDiagnostic.internalError && <p><span className="font-semibold text-text">Error interno sanitizado:</span> <code>{sameBoyDiagnostic.internalError}</code></p>}
            {sameBoyDiagnostic.events.length > 0 && <ol aria-label="SameBoy startup operation timeline" className="mt-2 space-y-1 border-t border-token pt-2 font-mono text-[11px] leading-4">
              {sameBoyDiagnostic.events.map((event, index) => <li className="break-words" key={`${event.label}-${event.event}-${index}`}>
                {event.label}: {event.event} at {event.elapsedMs} ms{event.durationMs === undefined ? "" : ` (${event.durationMs} ms)`}{event.internalError ? `; ${event.internalError}` : ""}
              </li>)}
            </ol>}
          </section>}
          <p>Emulator assets must be served from the separate origin allowed by the player’s frame policy.</p>
        </div>
      </details>
    </section>
  );
}
