export type PlayerFrameMessage =
  | { type: "frame-ready" }
  | {
      type: "status";
      status: "loading" | "ready" | "error";
      progress?: number;
      errorCode?: string;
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
