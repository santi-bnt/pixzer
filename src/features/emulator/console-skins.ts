import type { NormalizedRect } from "@/features/emulator/console-geometry";

/** A declarative skin contract: art, mapping canvas, render frames and hit slop share one coordinate space. */
export type ConsoleSkinDefinition = {
  id: string;
  console: "gb" | "gbc" | "gba" | "nds" | "n64";
  label: string;
  assets: { shell?: string; overlay?: string };
  orientations: Partial<Record<"portrait" | "landscape", {
    reference: { width: number; height: number };
    screen: NormalizedRect;
      dpad: { visual: NormalizedRect; hitSlop: number };
    controls: Record<string, { visual: NormalizedRect; hitSlop: number }>;
    opacity: number;
  }>>;
  viewports?: Partial<Record<"mobilePortrait" | "mobileLandscape" | "tablet" | "desktop", {
    reference: { width: number; height: number };
    screen: NormalizedRect;
    dpad: { visual: NormalizedRect; hitSlop: number };
    controls: Record<string, { visual: NormalizedRect; hitSlop: number }>;
  }>>;
  colors: readonly string[];
  animations: { pressDepth: number; pressMs: number; releaseMs: number };
};

/** Original pixzer skin. Measurements use normalized reference coordinates, not rendered pixels. */
export const PIXZER_GB_MODERN_SKIN: ConsoleSkinDefinition = {
  id: "pixzer.gb.modern.v1",
  console: "gb",
  label: "Moderno",
  assets: {},
  orientations: {
    portrait: {
      reference: { width: 390, height: 844 },
      screen: { left: 0.06, top: 0.10, width: 0.88, height: 0.365 },
      dpad: { visual: { left: 0.07, top: 0.60, width: 0.36, height: 0.16635 }, hitSlop: 0.018 },
      controls: {
        b: { visual: { left: 0.62, top: 0.65, width: 0.14, height: 0.0647 }, hitSlop: 0.035 },
        a: { visual: { left: 0.79, top: 0.60, width: 0.14, height: 0.0647 }, hitSlop: 0.035 },
        select: { visual: { left: 0.36, top: 0.84, width: 0.12, height: 0.0554 }, hitSlop: 0.025 },
        start: { visual: { left: 0.52, top: 0.84, width: 0.12, height: 0.0554 }, hitSlop: 0.025 },
      },
      opacity: 1,
    },
    landscape: {
      reference: { width: 900, height: 500 },
      screen: { left: 0.2535, top: 0.1, width: 0.493, height: 0.8 },
      dpad: { visual: { left: 0.015, top: 0.31, width: 0.21, height: 0.378 }, hitSlop: 0.014 },
      controls: {
        b: { visual: { left: 0.79, top: 0.49, width: 0.09, height: 0.162 }, hitSlop: 0.035 },
        a: { visual: { left: 0.88, top: 0.34, width: 0.09, height: 0.162 }, hitSlop: 0.035 },
        select: { visual: { left: 0.04, top: 0.72, width: 0.07, height: 0.15 }, hitSlop: 0.02 },
        start: { visual: { left: 0.14, top: 0.72, width: 0.07, height: 0.15 }, hitSlop: 0.02 },
      },
      opacity: 1,
    },
  },
  // Original pixzer maps: positions are normalized per viewport class. Button
  // diameters and the 10:9 display ratio are constrained separately in CSS.
  viewports: {
    mobilePortrait: {
      reference: { width: 390, height: 844 },
      screen: { left: 0.04, top: 0.05, width: 0.92, height: 0.35 },
        dpad: { visual: { left: 0.06, top: 0.55, width: 0.31, height: 0.17 }, hitSlop: 0.02 },
      controls: {
        b: { visual: { left: 0.62, top: 0.64, width: 0.14, height: 0.065 }, hitSlop: 0.03 },
        a: { visual: { left: 0.80, top: 0.53, width: 0.14, height: 0.065 }, hitSlop: 0.03 },
        select: { visual: { left: 0.31, top: 0.79, width: 0.15, height: 0.04 }, hitSlop: 0.03 },
        start: { visual: { left: 0.54, top: 0.79, width: 0.15, height: 0.04 }, hitSlop: 0.03 },
      },
    },
    mobileLandscape: {
      reference: { width: 844, height: 390 },
      screen: { left: 0.294, top: 0.10, width: 0.412, height: 0.80 },
      dpad: { visual: { left: 0.035, top: 0.34, width: 0.17, height: 0.32 }, hitSlop: 0.02 },
      controls: {
        b: { visual: { left: 0.76, top: 0.53, width: 0.075, height: 0.17 }, hitSlop: 0.03 },
        a: { visual: { left: 0.85, top: 0.36, width: 0.075, height: 0.17 }, hitSlop: 0.03 },
        select: { visual: { left: 0.075, top: 0.76923, width: 0.09, height: 0.08413 }, hitSlop: 0.03 },
        start: { visual: { left: 0.79778, top: 0.76923, width: 0.09, height: 0.08413 }, hitSlop: 0.03 },
      },
    },
    tablet: {
      reference: { width: 1024, height: 768 },
      screen: { left: 0.17, top: 0.05, width: 0.66, height: 0.72 },
        dpad: { visual: { left: 0.11, top: 0.62, width: 0.19, height: 0.25 }, hitSlop: 0.02 },
      controls: {
        b: { visual: { left: 0.67, top: 0.72, width: 0.075, height: 0.10 }, hitSlop: 0.03 },
        a: { visual: { left: 0.79, top: 0.62, width: 0.075, height: 0.10 }, hitSlop: 0.03 },
        select: { visual: { left: 0.40, top: 0.82, width: 0.09, height: 0.05 }, hitSlop: 0.03 },
        start: { visual: { left: 0.52, top: 0.82, width: 0.09, height: 0.05 }, hitSlop: 0.03 },
      },
    },
    desktop: {
      reference: { width: 1440, height: 900 },
      screen: { left: 0.28, top: 0.05, width: 0.44, height: 0.75 },
      dpad: { visual: { left: 0.06, top: 0.62, width: 0.12, height: 0.20 }, hitSlop: 0.02 },
      controls: {
        b: { visual: { left: 0.76, top: 0.67, width: 0.05, height: 0.08 }, hitSlop: 0.03 },
        a: { visual: { left: 0.84, top: 0.58, width: 0.05, height: 0.08 }, hitSlop: 0.03 },
        select: { visual: { left: 0.40, top: 0.86, width: 0.075, height: 0.045 }, hitSlop: 0.025 },
        start: { visual: { left: 0.51, top: 0.86, width: 0.075, height: 0.045 }, hitSlop: 0.025 },
      },
    },
  },
  colors: ["#20242b", "#d2d4d0", "#d63c42", "#4b8490", "#a5a84e"],
  animations: { pressDepth: 2, pressMs: 55, releaseMs: 75 },
};

export function normalizedRectStyle(rect: NormalizedRect) {
  return {
    left: `${rect.left * 100}%`,
    top: `${rect.top * 100}%`,
    width: `${rect.width * 100}%`,
    height: `${rect.height * 100}%`,
  };
}
