export type PlayerFrameMessage =
  | { type: "frame-ready" }
  | { type: "key-input"; code: string; pressed: boolean }
  | {
      type: "status";
      status: "loading" | "ready" | "error";
      progress?: number;
      errorCode?: string;
      diagnosticStage?: string;
      internalError?: string;
    }
  | {
      type: "diagnostic";
      code: "rom-received" | "wasm-initialized" | "rom-loaded" | "execution-started" | "operation" | "core-registry-validated" | "rom-blob-accepted" | "core-runtime-ready" | "runtime-error" | "runtime-rejection" | "audio-test-tone" | "html-audio-test";
      bytes?: number;
      errorCode?: string;
      stage?: string;
      operation?: "frame-load" | "frame-ready" | "rom-transfer" | "launch-validation" | "runtime-module" | "core-script" | "wasm-runtime" | "audio-context" | "sameboy-runtime" | "rom-bytes" | "sameboy-pz-load" | "sameboy-load-rom" | "audio-resume" | "initial-battery" | "initial-state" | "first-frame";
      operationEvent?: "started" | "completed" | "failed" | "pending";
      durationMs?: number;
      internalError?: string;
      audioTestEvent?: "started" | "completed" | "no-signal";
      audioElementEvent?: "started" | "resolved" | "rejected" | "ended" | "timed-out";
      audioElementErrorName?: "NotAllowedError" | "NotSupportedError" | "AbortError" | "SecurityError" | "EncodingError" | "MediaError";
      audioElementReadyState?: number;
      audioElementNetworkState?: number;
      audioElementCurrentTime?: number;
      audioElementDuration?: number | null;
      audioPath?: "iframe";
      contextState?: "running" | "suspended" | "interrupted" | "closed" | "unavailable";
      contextSampleRate?: number | null;
      audioSessionAvailable?: boolean;
      audioSessionType?: string;
      audioSessionState?: "active" | "interrupted" | "inactive" | "unavailable";
      rms?: number;
      peak?: number;
      signalDetected?: boolean;
    }
  | { type: "save-state" | "save-battery"; payload: Uint8Array | ArrayBuffer }
  | { type: "request-load-state" | "request-load-battery" | "frame-exit" };

export function parsePlayerFrameMessage(
  value: unknown,
  nonce: string,
): PlayerFrameMessage | null;
export function resolvePlayerOrigin(
  configuredOrigin: string,
  appOrigin: string,
): string | null;
export function resolveConsolePlayerOrigin(
  consoleId: string,
  engine: "emulatorjs" | "sameboy-direct" | undefined,
  emulatorOrigin: string,
  sameBoyOrigin: string,
  appOrigin: string,
): string | null;
export function getConsolePlayerUnavailableMessage(systemName: string): string;
export const PLAYER_MAX_ROM_BYTES: number;
export const PLAYER_MAX_SAVE_BYTES: number;
