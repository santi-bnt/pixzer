export type NdsFrameMessage =
  | { type: "frame-ready" }
  | { type: "status"; status: "loading" | "ready" | "error"; progress?: number; errorCode?: string }
  | { type: "save-state" | "save-battery"; payload: Uint8Array | ArrayBuffer }
  | { type: "request-load-state" | "request-load-battery" | "frame-exit" };

export function parseNdsFrameMessage(value: unknown, nonce: string): NdsFrameMessage | null;
export function resolveNdsPlayerOrigin(configuredOrigin: string, appOrigin: string): string | null;
export const NDS_PLAYER_MAX_ROM_BYTES: number;
export const NDS_PLAYER_MAX_SAVE_BYTES: number;
