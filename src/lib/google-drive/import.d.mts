export type DriveImportMetadata = {
  id: string;
  fileName: string;
  title: string;
  console: "gb" | "gbc" | "gba" | "nds" | "n64";
  sizeBytes: number;
  md5Checksum: string;
};
export function validateDriveImportMetadata(value: unknown, permissionId: string): DriveImportMetadata | null;
export function isRecognizedRomHeader(header: Uint8Array, consoleId: DriveImportMetadata["console"]): boolean;
export function isImportedDriveObjectKey(objectKey: unknown, userId: unknown, fileId: unknown): boolean;
export function normalizePickerFileIds(value: unknown): string[];
