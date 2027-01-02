"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { LibraryGame } from "@/lib/db/library";

const consoleName: Record<LibraryGame["console"], string> = {
  gb: "Game Boy", gbc: "Game Boy Color", gba: "Game Boy Advance", nds: "Nintendo DS", n64: "Nintendo 64",
};
const coverPath: Record<LibraryGame["console"], string> = {
  gb: "/console-hardware/game-boy.webp", gbc: "/console-hardware/game-boy-color.webp",
  gba: "/console-hardware/game-boy-advance.webp", nds: "/console-hardware/nintendo-ds.webp",
  n64: "/console-hardware/nintendo-64.webp",
};
type IgdbCover = { id: string; title: string; platforms: string[]; releaseRegions?: number[] };

function isIgdbCover(entry: unknown): entry is IgdbCover {
  if (!entry || typeof entry !== "object") return false;
  const candidate = entry as Record<string, unknown>;
  return typeof candidate.id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(candidate.id) &&
    typeof candidate.title === "string" && Array.isArray(candidate.platforms) && candidate.platforms.every((platform) => typeof platform === "string") &&
    (candidate.releaseRegions === undefined || (Array.isArray(candidate.releaseRegions) && candidate.releaseRegions.every(Number.isSafeInteger)));
}

function NdsIcon({ icon }: { icon: unknown }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!icon || typeof icon !== "object") return;
    const value = icon as Record<string, unknown>;
    if (value.format !== "nds-4bpp" || typeof value.tiles !== "string" || !/^[a-f0-9]{1024}$/.test(value.tiles) ||
        typeof value.palette !== "string" || !/^[a-f0-9]{64}$/.test(value.palette)) return;
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const tiles = value.tiles.match(/../g)?.map((byte) => Number.parseInt(byte, 16)) ?? [];
    const paletteBytes = value.palette.match(/../g)?.map((byte) => Number.parseInt(byte, 16)) ?? [];
    const palette = Array.from({ length: 16 }, (_, index) => {
      const color = paletteBytes[index * 2]! | (paletteBytes[index * 2 + 1]! << 8);
      const channel = (part: number) => Math.round(((color >> part) & 31) * 255 / 31);
      return [channel(0), channel(5), channel(10), index === 0 ? 0 : 255] as const;
    });
    const image = context.createImageData(32, 32);
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
      const tile = Math.floor(y / 8) * 4 + Math.floor(x / 8);
      const within = (y % 8) * 8 + (x % 8);
      const packed = tiles[tile * 32 + Math.floor(within / 2)] ?? 0;
      const colorIndex = within % 2 === 0 ? packed & 15 : packed >> 4;
      image.data.set(palette[colorIndex] ?? [0, 0, 0, 0], (y * 32 + x) * 4);
    }
    context.putImageData(image, 0, 0);
  }, [icon]);
  if (!icon) return null;
  return <canvas aria-label="Embedded Nintendo DS game icon" className="size-10 rounded-md [image-rendering:pixelated]" height={32} ref={canvasRef} width={32} />;
}

function hasNdsIcon(icon: unknown): boolean {
  if (!icon || typeof icon !== "object") return false;
  const value = icon as Record<string, unknown>;
  return value.format === "nds-4bpp" && typeof value.tiles === "string" && /^[a-f0-9]{1024}$/.test(value.tiles) &&
    typeof value.palette === "string" && /^[a-f0-9]{64}$/.test(value.palette);
}

function EditGameTitle({ game }: { game: LibraryGame }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(game.title);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [coverBusy, setCoverBusy] = useState(false);
  const [covers, setCovers] = useState<{ id: string; title: string; platforms: string[] }[]>([]);
  const [selectedCover, setSelectedCover] = useState(game.coverImageId);
  const [coverUnavailable, setCoverUnavailable] = useState(false);
  const [renameError, setRenameError] = useState(false);
  const [renameBusy, setRenameBusy] = useState(false);
  const [identifyBusy, setIdentifyBusy] = useState(false);
  const [identifyError, setIdentifyError] = useState(false);
  const [identifyNotice, setIdentifyNotice] = useState<string | null>(null);
  const [identifySuggestion, setIdentifySuggestion] = useState<string | null>(null);
  async function identifyExistingGame(acceptSuggestedTitle = false) {
    if (identifyBusy) return;
    setIdentifyBusy(true);
    setIdentifyError(false);
    setIdentifyNotice(null);
    try {
      const response = await fetch(`/api/games/${encodeURIComponent(game.id)}/identify`, {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...(acceptSuggestedTitle ? { acceptSuggestedTitle: true } : {}) }),
      });
      const value: unknown = await response.json().catch(() => null);
      if (!response.ok || !value || typeof value !== "object" || !("identified" in value) || value.identified !== true) throw new Error("identify-failed");
      const result = value as Record<string, unknown>;
      if (typeof result.title === "string") setTitle(result.title);
      if (result.titleNeedsConfirmation === true && typeof result.suggestedTitle === "string") {
        setIdentifySuggestion(result.suggestedTitle);
        setIdentifyNotice(null);
      } else {
        setIdentifySuggestion(null);
        setIdentifyNotice(result.titleUpdated === true ? `Title updated to “${result.title}”.` :
          result.coverFound === true ? "Game identified with cover." :
            result.iconAvailable === true ? "Game identified with its Nintendo DS icon." :
              "Game metadata read. You can choose a cover in Edit information.");
      }
      setOpen(false);
      router.refresh();
    } catch { setIdentifyError(true); }
    finally { setIdentifyBusy(false); }
  }
  async function findCovers() {
    setCoverBusy(true); setCoverUnavailable(false); setCovers([]);
    try {
      const response = await fetch("/api/games/covers", { method: "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title, console: game.console }) });
      const value: unknown = await response.json().catch(() => null);
      if (!response.ok || !value || typeof value !== "object" || !("covers" in value) || !Array.isArray(value.covers)) throw new Error("cover-search-failed");
      setCovers(value.covers.filter(isIgdbCover));
    } catch { setCoverUnavailable(true); } finally { setCoverBusy(false); }
  }
  async function save() {
    setBusy(true); setError(false);
    try {
      const response = await fetch(`/api/games/${encodeURIComponent(game.id)}/metadata`, {
        method: "PATCH", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title, ...(selectedCover && selectedCover !== game.coverImageId ? { coverProvider: "igdb", coverImageId: selectedCover } : {}) }),
      });
      if (!response.ok) throw new Error("save-failed");
      setOpen(false); router.refresh();
    } catch { setError(true); } finally { setBusy(false); }
  }
  async function renameInDrive() {
    const proposed = title.trim();
    if (!proposed || !window.confirm(`Rename the Google Drive file “${game.fileName}” to “${proposed}” while preserving its extension? This changes the file name in Drive.`)) return;
    setRenameBusy(true); setRenameError(false);
    try {
      const response = await fetch(`/api/games/${encodeURIComponent(game.id)}/drive-rename`, {
        method: "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ baseName: proposed }),
      });
      if (!response.ok) throw new Error("rename-failed");
      router.refresh();
    } catch { setRenameError(true); } finally { setRenameBusy(false); }
  }
  return <div className="min-w-0">
    {!open ? <div className="flex flex-wrap gap-2">
      <button className="min-h-10 rounded-lg border border-token px-3 text-sm font-medium hover:border-accent" onClick={() => setOpen(true)} type="button">Edit information</button>
      {game.storageProvider === "google_drive" && <button className="min-h-10 rounded-lg border border-token px-3 text-sm font-medium hover:border-accent disabled:opacity-50" disabled={identifyBusy} onClick={() => void identifyExistingGame()} type="button">{identifyBusy ? "Identifying…" : "Identify game"}</button>}
      {identifyNotice && <p className="w-full text-xs text-muted" role="status">{identifyNotice}</p>}
      {identifySuggestion && <div className="w-full rounded-xl border border-token bg-surface-soft p-3" role="status">
        <p className="text-sm">The previous DS parser may have joined the publisher to this title. The ROM metadata suggests <strong>{identifySuggestion}</strong>. Use this title?</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <button className="min-h-9 rounded-lg bg-accent px-3 text-xs font-semibold text-[var(--accent-contrast)] disabled:opacity-50" disabled={identifyBusy} onClick={() => void identifyExistingGame(true)} type="button">Use suggested title</button>
          <button className="min-h-9 rounded-lg border border-token px-3 text-xs" onClick={() => setIdentifySuggestion(null)} type="button">Keep current title</button>
        </div>
      </div>}
      {identifyError && <p className="w-full text-xs text-accent" role="alert">Could not identify this file in Drive. Its current title and contents were preserved.</p>}
    </div> :
      <div className="flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor={`game-title-${game.id}`}>Visible game title</label>
        <input className="min-h-10 min-w-0 flex-1 rounded-lg border border-token bg-surface-soft px-3 text-sm" id={`game-title-${game.id}`} maxLength={160} onChange={(event) => setTitle(event.currentTarget.value)} value={title} />
        <button className="min-h-10 rounded-lg bg-accent px-3 text-sm font-semibold text-[var(--accent-contrast)] disabled:opacity-50" disabled={busy || !title.trim()} onClick={() => void save()} type="button">{busy ? "Saving…" : "Save"}</button>
        <button className="min-h-10 rounded-lg border border-token px-3 text-sm" onClick={() => { setTitle(game.title); setSelectedCover(game.coverImageId); setOpen(false); setError(false); }} type="button">Cancel</button>
        {game.storageProvider === "google_drive" && !game.driveImported && <button className="min-h-10 rounded-lg border border-token px-3 text-sm" disabled={renameBusy} onClick={() => void renameInDrive()} type="button">{renameBusy ? "Renaming…" : "Rename file in Drive"}</button>}
        <button className="min-h-10 rounded-lg border border-token px-3 text-sm" disabled={coverBusy} onClick={() => void findCovers()} type="button">{coverBusy ? "Searching…" : "Find a cover"}</button>
        {covers.map((cover) => <button aria-pressed={selectedCover === cover.id} className={`flex min-h-16 items-center gap-3 rounded-lg border p-2 text-left text-xs ${selectedCover === cover.id ? "border-accent" : "border-token"}`} key={cover.id} onClick={() => setSelectedCover(cover.id)} type="button"><Image alt="" className="h-14 w-10 rounded object-cover" height={56} src={`https://images.igdb.com/igdb/image/upload/t_cover_small/${cover.id}.jpg`} width={40} /><span><strong className="block">{cover.title}</strong><span>{cover.platforms.join(", ")}</span></span></button>)}
        {coverUnavailable && <span className="w-full text-xs text-muted" role="status">Cover search is unavailable. The console artwork remains as a fallback.</span>}
        {error && <span className="w-full text-xs text-accent" role="alert">Could not save the title. Try again.</span>}
        {renameError && <span className="w-full text-xs text-accent" role="alert">Drive could not confirm the rename. The library title and original file were not changed automatically.</span>}
      </div>}
  </div>;
}

export function GameLibraryGrid({ games }: { games: LibraryGame[] }) {
  return <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
    {games.map((game) => {
      const internalIcon = game.console === "nds" ? game.gameMetadata.icon : null;
      return <li className="panel overflow-hidden rounded-2xl" key={game.id}>
        <div className={`relative mx-auto grid aspect-[2/3] w-full max-w-[250px] place-items-center overflow-hidden bg-surface-soft ${game.coverImageId ? "" : "p-7"}`}>
          <Image alt={game.coverImageId ? `${game.title} cover` : `${consoleName[game.console]} hardware artwork`} className={game.coverImageId ? "object-contain" : "object-contain opacity-70"} fill sizes="(max-width: 639px) 80vw, (max-width: 1279px) 40vw, 250px" src={game.coverImageId ? `https://images.igdb.com/igdb/image/upload/t_cover_big_2x/${game.coverImageId}.jpg` : coverPath[game.console]} />
          {!game.coverImageId && game.console === "nds" && hasNdsIcon(internalIcon) && <div className="absolute bottom-3 right-3 rounded-lg border border-token bg-surface p-1.5 shadow-sm"><NdsIcon icon={internalIcon} /></div>}
        </div>
        <div className="space-y-3 p-5">
          <div>
            <h3 className="break-words text-lg font-semibold">{game.title}{game.isFavorite && <span className="ml-2 text-xs font-medium text-accent">Favorite</span>}</h3>
            <p className="mt-1 text-sm text-muted">{consoleName[game.console]}</p>
          </div>
          <div className="flex flex-wrap gap-x-2 gap-y-1 text-xs text-subtle">
            <span>{(game.sizeBytes / 1_000_000).toFixed(1)} MB</span><span aria-hidden="true">·</span>
            <span>{game.driveImported ? "Linked from Google Drive" : game.storageProvider === "google_drive" ? "Stored in Google Drive" : "Stored in private storage"}</span><span aria-hidden="true">·</span>
            <span>{game.storageProvider === "google_drive" ? "Experimental player · validation pending" : "Not playable yet"}</span>
          </div>
          <EditGameTitle game={game} key={`${game.id}:${game.title}`} />
          <details className="text-xs text-subtle"><summary className="min-h-9 cursor-pointer py-2">File details</summary><p className="break-all">{game.fileName}</p></details>
          <div className="flex flex-wrap gap-2">
            {game.storageProvider === "google_drive" && <a className="inline-flex min-h-10 items-center rounded-lg bg-accent px-3 text-sm font-semibold text-[var(--accent-contrast)] hover:opacity-90" href={`/play/${encodeURIComponent(game.id)}`}>Try player</a>}
            <a className="inline-flex min-h-10 items-center rounded-lg border border-token px-3 text-sm font-medium hover:border-accent" href={`/api/games/${encodeURIComponent(game.id)}/download`}>Download original</a>
            {game.storageProvider === "google_drive" && <DriveDelete game={game} />}
          </div>
        </div>
      </li>;
    })}
  </ul>;
}

function DriveDelete({ game }: { game: LibraryGame }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function remove() {
    if (!window.confirm(game.driveImported
      ? `Remove “${game.title}” from your pixzer library? The original file will stay unchanged in Google Drive.`
      : `Delete “${game.title}” from your Google Drive and pixzer library?`)) return;
    setBusy(true); setError(false);
    try {
      const response = await fetch(`/api/games/${encodeURIComponent(game.id)}/delete`, { method: "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" }, body: "{}" });
      const result: unknown = await response.json().catch(() => null);
      if (!response.ok || !result || typeof result !== "object" || !("deleted" in result) || result.deleted !== true ||
          (game.driveImported && (!("originalPreserved" in result) || result.originalPreserved !== true))) throw new Error("delete-failed");
      router.refresh();
    } catch { setError(true); } finally { setBusy(false); }
  }
  return <span><button className="min-h-10 rounded-lg border border-token px-3 text-sm text-muted hover:border-accent hover:text-accent disabled:opacity-50" disabled={busy} onClick={() => void remove()} type="button">{busy ? "Removing…" : game.driveImported ? "Remove from library" : "Delete"}</button>{error && <span className="ml-2 text-xs text-accent" role="alert">Delete failed.</span>}</span>;
}
