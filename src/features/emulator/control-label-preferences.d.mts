export type ControlLabelMode = "console" | "keys" | "both" | "none";
export function controlLabelPreferenceStorageKey(userId: string, consoleId: string): string;
export function normalizeControlLabelMode(value: unknown): ControlLabelMode | null;
export function defaultControlLabelMode(touchPrimary: boolean): ControlLabelMode;
