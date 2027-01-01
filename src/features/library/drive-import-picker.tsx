"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { normalizePickerFileIds } from "@/lib/google-drive/import.mjs";

type PickerData = { action?: unknown; docs?: unknown };
type PickerView = { setIncludeFolders(value: boolean): PickerView; setSelectFolderEnabled(value: boolean): PickerView };
type PickerInstance = { setVisible(value: boolean): void };
type PickerBuilder = {
  enableFeature(feature: string): PickerBuilder;
  addView(view: PickerView): PickerBuilder;
  setOAuthToken(token: string): PickerBuilder;
  setDeveloperKey(key: string): PickerBuilder;
  setAppId(appId: string): PickerBuilder;
  setCallback(callback: (data: PickerData) => void): PickerBuilder;
  build(): PickerInstance;
};
type PickerApi = {
  Action: { PICKED: string; CANCEL: string };
  Feature: { MULTISELECT_ENABLED: string };
  ViewId: { DOCS: string };
  PickerBuilder: new () => PickerBuilder;
  DocsView: new (id: string) => PickerView;
};
type PickerWindow = Window & {
  gapi?: { load(name: string, options: { callback: () => void; onerror: () => void }): void };
  google?: { picker?: PickerApi };
};

let pickerLoadPromise: Promise<void> | null = null;
function loadGooglePicker(): Promise<void> {
  const target = window as PickerWindow;
  if (target.google?.picker && target.gapi) return new Promise((resolve, reject) => {
    target.gapi!.load("picker", { callback: () => resolve(), onerror: () => reject(new Error("picker-load-failed")) });
  });
  if (pickerLoadPromise) return pickerLoadPromise;
  pickerLoadPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://apis.google.com/js/api.js";
    script.async = true;
    script.onload = () => {
      const api = (window as PickerWindow).gapi;
      if (!api) { reject(new Error("picker-load-failed")); return; }
      api.load("picker", { callback: () => resolve(), onerror: () => reject(new Error("picker-load-failed")) });
    };
    script.onerror = () => reject(new Error("picker-load-failed"));
    document.head.append(script);
  }).catch((error: unknown) => { pickerLoadPromise = null; throw error; });
  return pickerLoadPromise!;
}

function readAccessToken(value: unknown): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const token = (value as Record<string, unknown>).accessToken;
  return typeof token === "string" && token.length >= 20 && token.length <= 4096 ? token : null;
}

function summarize(value: unknown): string {
  if (!value || typeof value !== "object" || Array.isArray(value) || !Array.isArray((value as Record<string, unknown>).results)) {
    return "Drive could not complete the import. Try again.";
  }
  const results = (value as { results: unknown[] }).results;
  const count = (status: string) => results.filter((result) => result === status).length;
  const parts = [
    count("imported") ? `Imported ${count("imported")} ${count("imported") === 1 ? "game" : "games"}` : "",
    count("already-in-library") ? `${count("already-in-library")} already in your library` : "",
    count("duplicate-content") ? `${count("duplicate-content")} duplicate${count("duplicate-content") === 1 ? "" : "s"} skipped` : "",
    count("unsupported-file") ? `${count("unsupported-file")} unsupported file${count("unsupported-file") === 1 ? "" : "s"} skipped` : "",
    count("file-unavailable") ? `${count("file-unavailable")} inaccessible file${count("file-unavailable") === 1 ? "" : "s"} skipped` : "",
    count("quota-exceeded") ? "Storage quota reached" : "",
  ].filter(Boolean);
  return parts.join(". ") || "No games were imported.";
}

export function DriveImportPicker({ apiKey, appId, enabled }: { apiKey: string | null; appId: string | null; enabled: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const configured = enabled && Boolean(apiKey && appId);

  async function openPicker() {
    if (!configured || !apiKey || !appId || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const [tokenResponse] = await Promise.all([
        fetch("/api/drive/picker-token", { method: "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" }, body: "{}" }),
        loadGooglePicker(),
      ]);
      const token = tokenResponse.ok ? readAccessToken(await tokenResponse.json().catch(() => null)) : null;
      const picker = (window as PickerWindow).google?.picker;
      if (!token || !picker) throw new Error("picker-token-unavailable");
      const view = new picker.DocsView(picker.ViewId.DOCS).setIncludeFolders(false).setSelectFolderEnabled(false);
      new picker.PickerBuilder()
        .enableFeature(picker.Feature.MULTISELECT_ENABLED)
        .addView(view)
        .setOAuthToken(token)
        .setDeveloperKey(apiKey)
        .setAppId(appId)
        .setCallback((data) => {
          if (data.action === picker.Action.CANCEL) { setBusy(false); return; }
          if (data.action !== picker.Action.PICKED) return;
          const fileIds = normalizePickerFileIds(data.docs);
          if (!fileIds.length || fileIds.length > 20) {
            setMessage("Choose between 1 and 20 Drive files.");
            setBusy(false);
            return;
          }
          void fetch("/api/drive/import", {
            method: "POST", credentials: "same-origin", cache: "no-store",
            headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fileIds }),
          }).then(async (response) => {
            const result: unknown = await response.json().catch(() => null);
            if (!response.ok) throw new Error("drive-import-failed");
            setMessage(summarize(result));
            router.refresh();
          }).catch(() => setMessage("pixzer could not import the selected files. Your Drive files were not changed."))
            .finally(() => setBusy(false));
        })
        .build()
        .setVisible(true);
    } catch {
      setMessage("Google Picker could not open. Check the Preview Google Picker configuration and try again.");
      setBusy(false);
    }
  }

  return <div className="mt-3 flex flex-wrap items-center gap-3">
    <button className="min-h-10 rounded-xl border border-token px-4 text-sm font-semibold hover:border-accent disabled:opacity-60" disabled={!configured || busy} onClick={() => void openPicker()} type="button">
      {busy ? "Opening Google Drive…" : "Import from Google Drive"}
    </button>
    {!configured && enabled && <span className="text-xs text-subtle">Google Picker is not configured for this Preview.</span>}
    {message && <p className="w-full text-sm text-muted" role="status">{message}</p>}
  </div>;
}
