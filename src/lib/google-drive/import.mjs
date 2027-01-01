import { validateDriveGameUpload } from "./contracts.mjs";

const GB_LOGO = [0xce,0xed,0x66,0x66,0xcc,0x0d,0x00,0x0b,0x03,0x73,0x00,0x83,0x00,0x0c,0x00,0x0d,0x00,0x08,0x11,0x1f,0x88,0x89,0x00,0x0e,0xdc,0xcc,0x6e,0xe6,0xdd,0xdd,0xd9,0x99,0xbb,0xbb,0x67,0x63,0x6e,0x0e,0xec,0xcc,0xdd,0xdc,0x99,0x9f,0xbb,0xb9,0x33,0x3e];

function record(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value : null;
}

export function validateDriveImportMetadata(value, permissionId) {
  const file = record(value);
  if (!file || typeof permissionId !== "string" || !permissionId ||
      typeof file.id !== "string" || !/^[A-Za-z0-9_-]{1,256}$/.test(file.id) ||
      typeof file.name !== "string" || typeof file.size !== "string" || !/^\d+$/.test(file.size) ||
      !/^[a-f0-9]{32}$/i.test(typeof file.md5Checksum === "string" ? file.md5Checksum : "") ||
      file.trashed === true || !record(file.capabilities) || file.capabilities.canDownload !== true ||
      !Array.isArray(file.owners) || !file.owners.some((owner) => record(owner)?.permissionId === permissionId) ||
      (typeof file.mimeType === "string" && file.mimeType.startsWith("application/vnd.google-apps."))) return null;

  const sizeBytes = Number(file.size);
  const title = file.name.replace(/\.[^.]+$/, "").trim();
  const validated = validateDriveGameUpload({ fileName: file.name, title, sizeBytes });
  if (!validated) return null;
  return {
    id: file.id,
    fileName: validated.fileName,
    title: validated.title,
    console: validated.console,
    sizeBytes: validated.sizeBytes,
    md5Checksum: file.md5Checksum.toLowerCase(),
  };
}

export function isRecognizedRomHeader(header, consoleId) {
  if (!(header instanceof Uint8Array)) return false;
  if (consoleId === "gb" || consoleId === "gbc") {
    if (header.length < 0x150 ||
        (consoleId === "gbc" && header[0x143] !== 0x80 && header[0x143] !== 0xc0) ||
        (consoleId === "gb" && header[0x143] === 0xc0)) return false;
    for (let i = 0; i < GB_LOGO.length; i++) if (header[0x104 + i] !== GB_LOGO[i]) return false;
    let checksum = 0;
    for (let i = 0x134; i <= 0x14c; i++) checksum = (checksum - header[i] - 1) & 0xff;
    return checksum === header[0x14d];
  }
  if (consoleId === "gba") {
    if (header.length < 0xc0 || !/^[A-Z0-9]{4}$/.test(new TextDecoder("ascii").decode(header.subarray(0xac, 0xb0)))) return false;
    let checksum = 0;
    for (let i = 0xa0; i <= 0xbc; i++) checksum = (checksum + header[i]) & 0xff;
    return ((-checksum - 0x19) & 0xff) === header[0xbd];
  }
  if (consoleId === "nds") {
    if (header.length < 0x200 || !/^[A-Z0-9]{4}$/.test(new TextDecoder("ascii").decode(header.subarray(0x0c, 0x10)))) return false;
    let crc = 0xffff;
    for (let i = 0; i < 0x15e; i++) {
      crc ^= header[i];
      for (let bit = 0; bit < 8; bit++) crc = (crc & 1) ? (crc >>> 1) ^ 0xa001 : crc >>> 1;
    }
    return crc === (header[0x15e] | (header[0x15f] << 8));
  }
  if (consoleId === "n64") {
    if (header.length < 0x40) return false;
    const magic = `${header[0].toString(16).padStart(2, "0")}${header[1].toString(16).padStart(2, "0")}${header[2].toString(16).padStart(2, "0")}${header[3].toString(16).padStart(2, "0")}`;
    return magic === "80371240" || magic === "37804012" || magic === "40123780";
  }
  return false;
}

export function isImportedDriveObjectKey(objectKey, userId, fileId) {
  return typeof objectKey === "string" && typeof userId === "string" && typeof fileId === "string" &&
    objectKey === `google-drive-import/${userId}/${fileId}`;
}

export function normalizePickerFileIds(value) {
  if (!Array.isArray(value)) return [];
  const ids = [];
  const seen = new Set();
  for (const item of value) {
    const id = record(item)?.id;
    if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,256}$/.test(id) || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}
