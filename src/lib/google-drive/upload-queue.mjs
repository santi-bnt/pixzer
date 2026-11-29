import { validateDriveGameUpload } from "./contracts.mjs";

const persistedStatuses = new Set(["pending", "uploading", "completed", "error", "cancelled"]);

export function driveFileIdentity(file) {
  return [
    String(file.name ?? "").normalize("NFC"),
    Number(file.size),
    Number(file.lastModified),
    String(file.webkitRelativePath ?? ""),
  ].join("\u0000");
}

export function inspectDriveQueueFile(file) {
  const baseTitle = String(file.name ?? "").replace(/\.[^.]+$/, "");
  const validated = validateDriveGameUpload({ fileName: file.name, title: baseTitle || "Game", sizeBytes: file.size });
  return validated ? { console: validated.console, title: validated.title, error: null } : {
    console: null,
    title: baseTitle,
    error: "Choose a GB, GBC, GBA, NDS, or N64 file no larger than 900 MB.",
  };
}

export function serializeDriveUploadQueue(items) {
  return items.map((item) => ({
    id: item.id,
    identity: item.identity,
    fileName: item.fileName,
    sizeBytes: item.sizeBytes,
    lastModified: item.lastModified,
    relativePath: item.relativePath,
    title: item.title,
    console: item.console,
    status: item.status,
    progress: item.progress,
    error: item.status === "uploading" ? "Upload interrupted. Re-select the same file to resume." : item.error,
    idempotencyKey: item.idempotencyKey,
    uploadId: item.uploadId,
    gameId: item.gameId,
    intentStarted: item.intentStarted,
  }));
}

export function restoreDriveUploadQueue(value) {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object" || typeof item.id !== "string" ||
        typeof item.fileName !== "string" || !Number.isSafeInteger(item.sizeBytes) || item.sizeBytes < 1 ||
        !Number.isFinite(item.lastModified) || typeof item.title !== "string" ||
        !persistedStatuses.has(item.status) || !Number.isFinite(item.progress) ||
        typeof item.idempotencyKey !== "string" || !/^[0-9a-f-]{36}$/i.test(item.idempotencyKey)) return [];
    const validated = validateDriveGameUpload({ fileName: item.fileName, title: item.title, sizeBytes: item.sizeBytes });
    if (!validated) return [];
    const interrupted = item.status === "uploading";
    return [{
      id: item.id,
      identity: typeof item.identity === "string" ? item.identity : "",
      fileName: validated.fileName,
      sizeBytes: validated.sizeBytes,
      lastModified: item.lastModified,
      relativePath: typeof item.relativePath === "string" ? item.relativePath : "",
      title: validated.title,
      console: validated.console,
      status: interrupted ? "error" : item.status,
      progress: item.status === "completed" ? 100 : Math.max(0, Math.min(99, Math.floor(item.progress))),
      error: interrupted ? "Upload interrupted. Re-select the same file to resume." :
        (typeof item.error === "string" ? item.error : null),
      idempotencyKey: item.idempotencyKey,
      uploadId: typeof item.uploadId === "string" ? item.uploadId : null,
      gameId: typeof item.gameId === "string" ? item.gameId : null,
      intentStarted: item.intentStarted === true,
      file: null,
    }];
  });
}

export function driveUploadQueueSummary(items) {
  const totalBytes = items.reduce((sum, item) => sum + item.sizeBytes, 0);
  const transferredBytes = items.reduce((sum, item) => sum + item.sizeBytes *
    (item.status === "completed" ? 1 : Math.max(0, Math.min(100, item.progress)) / 100), 0);
  return {
    completed: items.filter((item) => item.status === "completed").length,
    failed: items.filter((item) => item.status === "error").length,
    cancelled: items.filter((item) => item.status === "cancelled").length,
    total: items.length,
    progress: totalBytes === 0 ? 0 : Math.floor(transferredBytes / totalBytes * 100),
  };
}

export async function runDriveQueueSequentially(items, upload, update, shouldRun = () => true) {
  for (const item of items) {
    if ((item.status !== "pending" && item.status !== "error") || !shouldRun(item)) continue;
    let status = item.status;
    try {
      status = await upload(item) ?? item.status;
    } catch {
      // A failed item must not prevent later files from being attempted.
      status = "error";
    }
    update(item.id, status);
  }
}
