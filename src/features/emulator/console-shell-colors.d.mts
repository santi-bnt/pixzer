export type ConsoleShellColor = { id: string; label: string };
export function getConsoleShellColors(consoleId: string): ConsoleShellColor[];
export function consoleShellColorStorageKey(userId: string, consoleId: string): string;
export function normalizeConsoleShellColor(consoleId: string, value: unknown): string;
