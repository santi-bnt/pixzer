import type { ConsoleId } from "@/features/player/contracts";

export function createSaveSlotId(
  consoleId: ConsoleId,
  coreId: string,
  coreVersion: string,
  romSha256: string,
): string;
