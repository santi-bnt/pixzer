export function readDriveByteRange(
  fetcher: typeof fetch,
  accessToken: string,
  fileId: string,
  start: number,
  end: number,
  totalBytes: number,
): Promise<Uint8Array>;
