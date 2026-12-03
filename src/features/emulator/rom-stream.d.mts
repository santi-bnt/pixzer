export function readExactRomBlob(
  response: Response,
  expectedBytes: number,
  maximumBytes: number,
  onProgress?: (progress: number) => void,
): Promise<Blob>;
