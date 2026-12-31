export type GameBoyControlId = "dpad" | "a" | "b" | "start" | "select";
export type GameBoyControlAdjustment = { dx: number; dy: number; scale: number };
export type GameBoyControlLayout = {
  version: 1;
  portrait: Record<GameBoyControlId, GameBoyControlAdjustment>;
  landscape: Record<GameBoyControlId, GameBoyControlAdjustment>;
};
export type GameBoyControlRect = { left: number; top: number; width: number; height: number };
export const GAME_BOY_CONTROL_IDS: readonly GameBoyControlId[];
export function defaultGameBoyControlLayout(): GameBoyControlLayout;
export function parseGameBoyControlLayout(value: unknown): GameBoyControlLayout | null;
export function adjustGameBoyControlRects(baseRects: Record<GameBoyControlId, GameBoyControlRect>, adjustments: Record<GameBoyControlId, GameBoyControlAdjustment>): Record<GameBoyControlId, GameBoyControlRect>;
export function isValidGameBoyControlRects(rects: Record<GameBoyControlId, GameBoyControlRect>, screenRect: GameBoyControlRect | null): boolean;
