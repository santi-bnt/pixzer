import type { CSSProperties } from "react";

/** Normalized coordinates measured from the licensed, straight-on DMG-01 scan. */
export const GAME_BOY_DMG01_GEOMETRY = {
  sourceSize: { width: 2107, height: 3614 },
  screen: { left: 0.22686, top: 0.13918, width: 0.54627, height: 0.28445 },
  powerLed: { left: 0.13859, top: 0.23105, width: 0.00949, height: 0.00554 },
  dpad: { left: 0.09, top: 0.585, width: 0.255, height: 0.16 },
  buttons: {
    b: { left: 0.678, top: 0.66, width: 0.088, height: 0.047 },
    a: { left: 0.825, top: 0.603, width: 0.088, height: 0.047 },
    select: { left: 0.28952, top: 0.79413, width: 0.16232, height: 0.03182 },
    start: { left: 0.45325, top: 0.79413, width: 0.16232, height: 0.03182 },
  },
} as const;

export type NormalizedRect = { left: number; top: number; width: number; height: number };

export function normalizedRectStyle(rect: NormalizedRect): CSSProperties {
  return {
    left: `${rect.left * 100}%`,
    top: `${rect.top * 100}%`,
    width: `${rect.width * 100}%`,
    height: `${rect.height * 100}%`,
  };
}
