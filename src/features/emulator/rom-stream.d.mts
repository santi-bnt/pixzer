export function readExactRomBlob(
  response: Response,
  expectedBytes: number,
  maximumBytes: number,
  onProgress?: (progress: number, receivedBytes: number) => void,
): Promise<Blob>;
