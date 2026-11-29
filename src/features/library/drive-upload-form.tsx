"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Notice } from "@/components/ui";
import { DRIVE_UPLOAD_CHUNK_BYTES, nextDriveChunkRange, validateDriveGameUpload } from "@/lib/google-drive/contracts.mjs";
import { driveUploadLeaseRetryDelayMs, isDriveUploadLeaseBusy } from "@/lib/google-drive/lease-contracts.mjs";
import {
  driveFileIdentity,
  driveUploadQueueSummary,
  inspectDriveQueueFile,
  restoreDriveUploadQueue,
  runDriveQueueSequentially,
  serializeDriveUploadQueue,
  type DriveQueueItem,
} from "@/lib/google-drive/upload-queue.mjs";

type Capability = { uploadId: string; gameId: string; expectedSizeBytes: number; chunkSizeBytes: number };
const accept = ".gb,.gbc,.gba,.nds,.n64,.z64,.v64";

async function readJson(response: Response): Promise<Record<string, unknown> | null> {
  const value: unknown = await response.json().catch(() => null);
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function waitForLock(response: Response, attempt: number, signal?: AbortSignal): Promise<void> {
  const delayMs = driveUploadLeaseRetryDelayMs(response.headers.get("retry-after"), attempt);
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(resolve, delayMs);
    signal?.addEventListener("abort", () => { clearTimeout(timeout); reject(new Error("drive-upload-cancelled")); }, { once: true });
  });
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new Error("drive-upload-cancelled");
}

function errorText(code: unknown): string {
  switch (code) {
    case "drive-quota-exceeded": return "This file would exceed pixzer's 900 MB library quota or the active-upload limit.";
    case "drive-not-connected": return "Connect the same Google Drive account before uploading.";
    case "file-too-large": return "A game file must be 900 MB or smaller.";
    case "drive-file-not-confirmed": return "Google Drive has not confirmed this complete file. It was not added to your library.";
    case "drive-session-expired": return "This upload session expired. The old reservation may remain counted until reconciliation confirms cleanup.";
    case "drive-upload-interrupted": return "The connection interrupted the upload. Retry to resume from Google Drive's confirmed position.";
    case "drive-upload-status-unavailable": return "pixzer could not confirm the upload position. Your game was not marked as available.";
    case "drive-upload-cancelled": return "Upload cancelled. Any server reservation remains protected and may count toward quota until safe reconciliation.";
    default: return "The upload could not be confirmed. Your file was not marked as available.";
  }
}

async function queryOffset(uploadId: string, totalBytes: number, signal?: AbortSignal): Promise<{ offset: number; fileId?: string }> {
  for (let attempt = 0; attempt < 5; attempt++) {
    throwIfAborted(signal);
    const response = await fetch(`/api/drive/uploads/${encodeURIComponent(uploadId)}/status`, {
      credentials: "same-origin", cache: "no-store", signal,
    });
    const result = await readJson(response);
    if (isDriveUploadLeaseBusy(response.status, result?.error)) {
      if (attempt === 4) throw new Error("drive-upload-interrupted");
      await waitForLock(response, attempt, signal);
      continue;
    }
    if (!response.ok || !result) {
      if (response.status === 410) throw new Error("drive-session-expired");
      throw new Error(String(result?.error ?? "drive-upload-status-unavailable"));
    }
    if (result.complete === true && typeof result.fileId === "string") return { offset: totalBytes, fileId: result.fileId };
    const offset = Number(result.offset);
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > totalBytes) throw new Error("drive-upload-status-unavailable");
    return { offset };
  }
  throw new Error("drive-upload-interrupted");
}

async function uploadChunks(capability: Capability, file: File, onProgress: (value: number) => void, signal: AbortSignal): Promise<string> {
  let state = await queryOffset(capability.uploadId, file.size, signal);
  if (state.fileId) return state.fileId;
  let offset = state.offset;
  let attempts = 0;
  while (offset < file.size) {
    throwIfAborted(signal);
    const range = nextDriveChunkRange(offset, file.size, capability.chunkSizeBytes);
    if (!range) throw new Error("drive-upload-range-invalid");
    let response: Response;
    try {
      response = await fetch(`/api/drive/uploads/${encodeURIComponent(capability.uploadId)}/chunk`, {
        method: "PUT", credentials: "same-origin", cache: "no-store", signal,
        headers: { "Content-Range": range.contentRange, "Content-Type": "application/octet-stream" },
        body: file.slice(range.start, range.end + 1),
      });
    } catch {
      throwIfAborted(signal);
      if (attempts++ >= 4) throw new Error("drive-upload-interrupted");
      state = await queryOffset(capability.uploadId, file.size, signal);
      if (state.fileId) return state.fileId;
      offset = state.offset;
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(resolve, Math.min(4_000, 250 * (2 ** attempts)));
        signal.addEventListener("abort", () => { clearTimeout(timeout); reject(new Error("drive-upload-cancelled")); }, { once: true });
      });
      continue;
    }

    const result = await readJson(response);
    if (response.status === 410) throw new Error("drive-session-expired");
    if (response.status === 409 || response.status >= 500) {
      if (attempts++ >= 4) throw new Error(String(result?.error ?? "drive-upload-interrupted"));
      state = await queryOffset(capability.uploadId, file.size, signal);
      if (state.fileId) return state.fileId;
      offset = state.offset;
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(resolve, Math.min(4_000, 250 * (2 ** attempts)));
        signal.addEventListener("abort", () => { clearTimeout(timeout); reject(new Error("drive-upload-cancelled")); }, { once: true });
      });
      continue;
    }
    if (!response.ok || !result) throw new Error(String(result?.error ?? "drive-upload-rejected"));
    if (result.complete === true && typeof result.fileId === "string") { onProgress(100); return result.fileId; }
    const confirmedOffset = Number(result.offset);
    if (!Number.isSafeInteger(confirmedOffset) || confirmedOffset < 0 || confirmedOffset > file.size) throw new Error("drive-upload-range-invalid");
    if (confirmedOffset <= offset) {
      if (attempts++ >= 4) throw new Error("drive-upload-interrupted");
      state = await queryOffset(capability.uploadId, file.size, signal);
      if (state.fileId) return state.fileId;
      offset = state.offset;
      continue;
    }
    offset = confirmedOffset;
    attempts = 0;
    onProgress(Math.min(99, Math.floor(offset / file.size * 100)));
  }
  const finished = await queryOffset(capability.uploadId, file.size, signal);
  if (!finished.fileId) throw new Error("drive-upload-status-unavailable");
  return finished.fileId;
}

async function completeDriveUpload(uploadId: string, driveFileId: string, signal: AbortSignal): Promise<void> {
  for (let attempt = 0; attempt < 5; attempt++) {
    throwIfAborted(signal);
    const response = await fetch(`/api/drive/uploads/${encodeURIComponent(uploadId)}/complete`, {
      method: "POST", credentials: "same-origin", cache: "no-store", signal,
      headers: { "Content-Type": "application/json" }, body: JSON.stringify({ driveFileId }),
    });
    const result = await readJson(response);
    if (isDriveUploadLeaseBusy(response.status, result?.error)) {
      if (attempt === 4) throw new Error("drive-upload-interrupted");
      await waitForLock(response, attempt, signal);
      continue;
    }
    if (!response.ok || result?.verified !== true) throw new Error(String(result?.error ?? "drive-completion-unconfirmed"));
    return;
  }
  throw new Error("drive-upload-interrupted");
}

function formatSize(bytes: number): string {
  if (bytes < 1_000_000) return `${Math.max(1, Math.round(bytes / 1_000))} kB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

export function DriveUploadForm({ onUploaded, userId }: { onUploaded: () => void; userId: string }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const queueRef = useRef<DriveQueueItem[]>([]);
  const controllerRef = useRef<{ id: string; controller: AbortController } | null>(null);
  const runningRef = useRef(false);
  const [items, setItems] = useState<DriveQueueItem[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [queueRunning, setQueueRunning] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const replaceItems = useCallback((next: DriveQueueItem[] | ((current: DriveQueueItem[]) => DriveQueueItem[])) => {
    const value = typeof next === "function" ? next(queueRef.current) : next;
    queueRef.current = value;
    setItems(value);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const key = `pixzer-drive-upload-queue:${userId}`;
        const raw = sessionStorage.getItem(key);
        let restored: DriveQueueItem[] = [];
        if (raw) {
          restored = restoreDriveUploadQueue(JSON.parse(raw));
        } else {
          // Migrate the former single-upload metadata key without losing a resumable session.
          const legacyRaw = sessionStorage.getItem("pixzer-drive-active-upload");
          const legacy: unknown = legacyRaw ? JSON.parse(legacyRaw) : null;
          if (legacy && typeof legacy === "object" && "uploadId" in legacy && "fileName" in legacy &&
              "sizeBytes" in legacy && "lastModified" in legacy && typeof legacy.uploadId === "string" &&
              typeof legacy.fileName === "string" && typeof legacy.sizeBytes === "number" && Number.isSafeInteger(legacy.sizeBytes) &&
              typeof legacy.lastModified === "number" && Number.isFinite(legacy.lastModified)) {
            const inspected = inspectDriveQueueFile({ name: legacy.fileName, size: legacy.sizeBytes });
            if (!inspected.error) restored = [{
              id: crypto.randomUUID(), identity: driveFileIdentity({ name: legacy.fileName, size: legacy.sizeBytes, lastModified: legacy.lastModified }),
              fileName: legacy.fileName, sizeBytes: legacy.sizeBytes, lastModified: legacy.lastModified,
              relativePath: "", title: inspected.title, console: inspected.console, status: "error", progress: 0,
              error: "Upload interrupted. Re-select the same file to resume.", idempotencyKey: crypto.randomUUID(),
              uploadId: legacy.uploadId, gameId: null, intentStarted: true, file: null,
            }];
          }
        }
        queueRef.current = restored;
        setItems(restored);
      } catch {
        setNotice("Saved upload details could not be restored in this browser session.");
      }
      setHydrated(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [userId]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      const key = `pixzer-drive-upload-queue:${userId}`;
      if (items.length) {
        sessionStorage.setItem(key, JSON.stringify(serializeDriveUploadQueue(items)));
        sessionStorage.removeItem("pixzer-drive-active-upload");
      }
      else sessionStorage.removeItem(key);
    } catch { /* Quota or browser policy can disable sessionStorage; the current page still owns the File objects. */ }
  }, [hydrated, items, userId]);

  function selectFiles(files: FileList | File[]) {
    const selected = Array.from(files);
    if (!selected.length) return;
    setNotice(null);
    const existing = new Set(queueRef.current.map((item) => item.identity));
    const additions: DriveQueueItem[] = [];
    let duplicates = 0;
    for (const file of selected) {
      const identity = driveFileIdentity(file);
      const existingMatch = queueRef.current.find((item) => item.identity === identity);
      if (existing.has(identity)) {
        duplicates++;
        if (existingMatch && !existingMatch.file) {
          existingMatch.file = file;
          if (existingMatch.status === "error" || existingMatch.status === "cancelled") existingMatch.status = "pending";
          existingMatch.error = null;
        }
        continue;
      }
      existing.add(identity);
      const inspected = inspectDriveQueueFile(file);
      additions.push({
        id: crypto.randomUUID(), identity, fileName: file.name, sizeBytes: file.size,
        lastModified: file.lastModified, relativePath: file.webkitRelativePath ?? "",
        title: inspected.title, console: inspected.console, status: inspected.error ? "error" : "pending",
        progress: 0, error: inspected.error, idempotencyKey: crypto.randomUUID(),
        uploadId: null, gameId: null, intentStarted: false, file,
      });
    }
    replaceItems((current) => [...current, ...additions]);
    if (duplicates) setNotice(`${duplicates} duplicate ${duplicates === 1 ? "file was" : "files were"} already in this queue. Re-selected files were attached to their saved upload details.`);
    if (inputRef.current) inputRef.current.value = "";
  }

  function updateItem(id: string, update: Partial<DriveQueueItem>) {
    replaceItems((current) => current.map((item) => item.id === id ? { ...item, ...update } : item));
  }

  function updateTitle(id: string, title: string) { updateItem(id, { title }); }

  function persistQueueNow() {
    try {
      sessionStorage.setItem(`pixzer-drive-upload-queue:${userId}`, JSON.stringify(serializeDriveUploadQueue(queueRef.current)));
    } catch { /* In-memory upload remains usable when this browser blocks sessionStorage. */ }
  }

  async function uploadOne(item: DriveQueueItem): Promise<DriveQueueItem["status"]> {
    const current = queueRef.current.find((candidate) => candidate.id === item.id);
    if (!current?.file) return "error";
    const file = current.file;
    const validated = validateDriveGameUpload({ fileName: current.fileName, title: current.title, sizeBytes: current.sizeBytes });
    if (!validated) {
      updateItem(current.id, { status: "error", error: "Choose a valid supported file and title before uploading." });
      return "error";
    }
    const controller = new AbortController();
    controllerRef.current = { id: current.id, controller };
    updateItem(current.id, { status: "uploading", error: null, progress: current.progress });
    try {
      let capability: Capability | null = null;
      if (current.uploadId) {
        const resumeResponse = await fetch(`/api/drive/uploads/${encodeURIComponent(current.uploadId)}/resume`, {
          cache: "no-store", credentials: "same-origin", signal: controller.signal,
        });
        const resume = await readJson(resumeResponse);
        if (resumeResponse.ok && resume?.completed === true) {
          updateItem(current.id, { status: "completed", progress: 100, error: null });
          router.refresh();
          onUploaded();
          return "completed";
        }
        if (!resumeResponse.ok || !resume || typeof resume.gameId !== "string" || resume.fileName !== file.name || Number(resume.expectedSizeBytes) !== file.size) {
          throw new Error(String(resume?.error ?? (resumeResponse.status === 410 ? "drive-session-expired" : "drive-upload-status-unavailable")));
        }
        capability = { uploadId: current.uploadId, gameId: resume.gameId, expectedSizeBytes: file.size, chunkSizeBytes: DRIVE_UPLOAD_CHUNK_BYTES };
        updateItem(current.id, { gameId: resume.gameId });
      } else {
        // Persist the stable key before sending intent: if the response is lost, retry retrieves the same reservation.
        updateItem(current.id, { intentStarted: true });
        persistQueueNow();
        const intentResponse = await fetch("/api/drive/uploads", {
          method: "POST", credentials: "same-origin", cache: "no-store", signal: controller.signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...validated, idempotencyKey: current.idempotencyKey }),
        });
        const intent = await readJson(intentResponse);
        if (!intentResponse.ok || !intent) throw new Error(String(intent?.error ?? "drive-upload-intent-failed"));
        if (intent.completed === true) {
          updateItem(current.id, { status: "completed", progress: 100, uploadId: null, error: null });
          router.refresh();
          onUploaded();
          return "completed";
        }
        if (typeof intent.uploadId !== "string" || typeof intent.gameId !== "string") throw new Error("drive-upload-intent-failed");
        updateItem(current.id, { uploadId: intent.uploadId, gameId: intent.gameId });
        capability = { uploadId: intent.uploadId, gameId: intent.gameId,
          expectedSizeBytes: file.size, chunkSizeBytes: Number(intent.chunkSizeBytes) || DRIVE_UPLOAD_CHUNK_BYTES };
      }

      const driveFileId = await uploadChunks(capability, file, (progress) => updateItem(current.id, { progress }), controller.signal);
      await completeDriveUpload(capability.uploadId, driveFileId, controller.signal);
      updateItem(current.id, { status: "completed", progress: 100, error: null, uploadId: null });
      router.refresh();
      onUploaded();
      return "completed";
    } catch (caught) {
      const code = caught instanceof Error ? caught.message : "drive-upload-failed";
      if (code === "drive-session-expired") {
        // The server confirmed expiry; a fresh reservation gets a new idempotency key.
        // The old reservation can still count until provider reconciliation confirms cleanup.
        updateItem(current.id, { uploadId: null, gameId: null, intentStarted: false, idempotencyKey: crypto.randomUUID(), progress: 0 });
      }
      updateItem(current.id, {
        status: controller.signal.aborted ? "cancelled" : "error",
        error: controller.signal.aborted ? errorText("drive-upload-cancelled") :
          code === "reselect-required" ? "Re-select this exact file to resume; the browser cannot restore file contents after reload." : errorText(code),
      });
      return controller.signal.aborted ? "cancelled" : "error";
    } finally {
      if (controllerRef.current?.id === current.id) controllerRef.current = null;
    }
  }

  async function startQueue(ids?: string[]) {
    if (runningRef.current) return;
    runningRef.current = true;
    setQueueRunning(true);
    const selected = queueRef.current.filter((item) => (!ids || ids.includes(item.id)) &&
      (item.status === "pending" || item.status === "error") && item.file !== null);
    try {
      await runDriveQueueSequentially(selected, uploadOne, (id, status) => updateItem(id, { status }), (item) => {
        const latest = queueRef.current.find((candidate) => candidate.id === item.id);
        return Boolean(latest?.file && (latest.status === "pending" || latest.status === "error"));
      });
    } finally { runningRef.current = false; setQueueRunning(false); }
  }

  function cancelItem(id: string) {
    const active = controllerRef.current;
    if (active?.id === id) { active.controller.abort(); return; }
    updateItem(id, { status: "cancelled", error: "Cancelled before upload. No file was submitted." });
  }

  function removeItem(id: string) {
    const item = queueRef.current.find((candidate) => candidate.id === id);
    if (!item || item.status === "uploading" || (item.intentStarted && item.status !== "completed")) return;
    replaceItems((current) => current.filter((candidate) => candidate.id !== id));
  }

  function retryItem(id: string) {
    updateItem(id, { status: "pending", error: null });
    void startQueue([id]);
  }

  const summary = driveUploadQueueSummary(items);
  const pending = items.some((item) => item.status === "pending" && item.file);
  const hasErrors = summary.failed > 0 || summary.cancelled > 0;

  return (
    <div className="space-y-5 border-t border-token pt-5">
      <div>
        <h3 className="text-sm font-semibold">Add games to your private library</h3>
        <p className="mt-1 text-xs text-muted">Select multiple files. pixzer uploads one file at a time through authenticated 4 MiB chunks. Each completed file is verified by Google Drive before it appears in your library.</p>
      </div>
      <div
        className={`rounded-2xl border border-dashed p-5 text-center transition-colors sm:p-7 ${dragging ? "border-accent bg-surface-raised" : "border-token bg-surface-soft"}`}
        onDragEnter={(event) => { event.preventDefault(); setDragging(true); }}
        onDragOver={(event) => event.preventDefault()}
        onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
        onDrop={(event) => { event.preventDefault(); setDragging(false); selectFiles(event.dataTransfer.files); }}
      >
        <input ref={inputRef} accept={accept} className="sr-only" id="drive-game-files" multiple onChange={(event) => selectFiles(event.currentTarget.files ?? [])} type="file" />
        <p className="text-sm font-semibold">Drop game files here</p>
        <p className="mt-1 text-xs text-muted">GB, GBC, GBA, NDS, N64 · Up to 900 MB per account</p>
        <button className="mt-4 inline-flex min-h-11 items-center justify-center rounded-xl bg-accent px-4 text-sm font-semibold text-[var(--accent-contrast)]" onClick={() => inputRef.current?.click()} type="button">Select games</button>
      </div>

      {notice && <p className="text-sm text-muted" role="status">{notice}</p>}
      {items.length > 0 && (
        <section aria-labelledby="drive-upload-queue-heading" className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div><h4 className="font-semibold" id="drive-upload-queue-heading">Upload queue</h4><p className="mt-1 text-xs text-muted">{summary.completed} completed · {summary.failed} failed · {summary.cancelled} cancelled · {summary.total} total</p></div>
            <button className="min-h-11 w-full rounded-xl bg-accent px-4 text-sm font-semibold text-[var(--accent-contrast)] disabled:opacity-50 sm:w-auto" disabled={!pending || queueRunning} onClick={() => void startQueue()} type="button">{queueRunning ? "Uploading queue…" : "Upload all"}</button>
          </div>
          <div aria-label="Overall upload progress" aria-valuemax={100} aria-valuemin={0} aria-valuenow={summary.progress} className="h-2 overflow-hidden rounded-full bg-surface-raised" role="progressbar"><div className="h-full bg-accent transition-[width]" style={{ width: `${summary.progress}%` }} /></div>
          <ul className="space-y-3">
            {items.map((item) => {
              const active = item.status === "uploading";
              const canRemove = !active && (!item.intentStarted || item.status === "completed");
              return (
                <li className="rounded-2xl border border-token bg-surface-soft p-4" key={item.id}>
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <p className="break-all text-sm font-semibold">{item.fileName}</p>
                      <p className="mt-1 text-xs text-muted">{item.console?.toUpperCase() ?? "Unsupported format"} · {formatSize(item.sizeBytes)}</p>
                      {item.status !== "completed" && <label className="mt-3 block text-xs text-muted">Library title<input className="mt-1 min-h-10 w-full rounded-lg border border-token bg-surface px-3 text-sm text-foreground" disabled={active || item.intentStarted} maxLength={160} onChange={(event) => updateTitle(item.id, event.currentTarget.value)} value={item.title} /></label>}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                      <span className="rounded-full border border-token px-2.5 py-1 text-xs capitalize text-muted">{item.status}</span>
                      {(active || item.status === "pending") && <button className="min-h-10 rounded-lg border border-token px-3 text-xs font-semibold" onClick={() => cancelItem(item.id)} type="button">Cancel</button>}
                      {(item.status === "error" || item.status === "cancelled") && <button className="min-h-10 rounded-lg border border-token px-3 text-xs font-semibold disabled:opacity-50" disabled={!item.file} onClick={() => retryItem(item.id)} type="button">Retry</button>}
                      {canRemove && <button aria-label={`Remove ${item.fileName} from queue`} className="min-h-10 rounded-lg border border-token px-3 text-xs font-semibold" onClick={() => removeItem(item.id)} type="button">Remove</button>}
                    </div>
                  </div>
                  {(active || item.progress > 0) && <div className="mt-3 space-y-1"><div className="flex justify-between text-xs text-muted"><span>{active ? "Uploading through pixzer to Google Drive" : item.status === "completed" ? "Stored and confirmed" : "Confirmed transfer progress"}</span><span>{item.progress}%</span></div><div aria-label={`${item.fileName} upload progress`} aria-valuemax={100} aria-valuemin={0} aria-valuenow={item.progress} className="h-2 overflow-hidden rounded-full bg-surface-raised" role="progressbar"><div className="h-full bg-accent transition-[width]" style={{ width: `${item.progress}%` }} /></div></div>}
                  {item.error && <p className="mt-3 text-sm text-danger" role="alert">{item.error}</p>}
                  {item.status === "completed" && <p className="mt-3 text-sm text-success" role="status">Google Drive confirmed the file. It is stored, not playable until an emulator is integrated.</p>}
                  {!item.file && item.status !== "completed" && <p className="mt-3 text-xs text-muted">Re-select the same file to resume. Browser storage keeps queue metadata only, not the game file.</p>}
                </li>
              );
            })}
          </ul>
          {hasErrors && <p className="text-sm text-muted" role="status">{summary.completed} files stored, {summary.failed + summary.cancelled} need attention. Google Drive confirmation is required before a file enters the library.</p>}
        </section>
      )}
      <Notice title="Private storage" body="The queue stores only file metadata and server upload identifiers in this browser session. Google Drive session URLs, tokens, and game bytes are never persisted here. A cancelled server reservation can remain counted until expiry and safe reconciliation confirms its state." />
    </div>
  );
}
