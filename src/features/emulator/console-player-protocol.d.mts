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
      code: "rom-received" | "wasm-initialized" | "rom-loaded" | "execution-started" | "core-registry-validated" | "rom-blob-accepted" | "core-runtime-ready" | "runtime-error" | "runtime-rejection";
      bytes?: number;
      errorCode?: string;
      stage?: string;
      internalError?: string;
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
export const PLAYER_MAX_ROM_BYTES: number;
export const PLAYER_MAX_SAVE_BYTES: number;
