const CONSOLES = new Set(["gb", "gbc", "gba", "nds", "n64"]);
const CHECKSUM = /^[a-f0-9]{64}$/i;

/** IndexedDB heads are already keyed by account and game; this slot adds core/ROM compatibility. */
export function createSaveSlotId(consoleId, coreId, coreVersion, romSha256) {
  if (
    !CONSOLES.has(consoleId) ||
    typeof coreId !== "string" ||
    !/^[a-z0-9_-]{1,64}$/i.test(coreId) ||
    typeof coreVersion !== "string" ||
    !/^[a-z0-9.-]{1,32}$/i.test(coreVersion) ||
    typeof romSha256 !== "string" ||
    !CHECKSUM.test(romSha256)
  ) {
    throw new Error("save-identity-invalid");
  }
  return `v1:${consoleId}:${coreId}:${coreVersion}:${romSha256.toLowerCase()}`;
}
