import test from "node:test";
import assert from "node:assert/strict";
import { isOwnedDriveImportMetadata } from "../../../src/lib/google-drive/contracts.mjs";
import { isImportedDriveObjectKey, isRecognizedRomHeader, normalizePickerFileIds, validateDriveImportMetadata } from "../../../src/lib/google-drive/import.mjs";

const gbLogo = [0xce,0xed,0x66,0x66,0xcc,0x0d,0x00,0x0b,0x03,0x73,0x00,0x83,0x00,0x0c,0x00,0x0d,0x00,0x08,0x11,0x1f,0x88,0x89,0x00,0x0e,0xdc,0xcc,0x6e,0xe6,0xdd,0xdd,0xd9,0x99,0xbb,0xbb,0x67,0x63,0x6e,0x0e,0xec,0xcc,0xdd,0xdc,0x99,0x9f,0xbb,0xb9,0x33,0x3e];

function validGbHeader(color = false) {
  const header = new Uint8Array(0x200);
  header.set(gbLogo, 0x104);
  header.set(new TextEncoder().encode("HOMEBREW"), 0x134);
  header[0x143] = color ? 0x80 : 0;
  header[0x14a] = 1;
  let checksum = 0;
  for (let i = 0x134; i <= 0x14c; i++) checksum = (checksum - header[i] - 1) & 0xff;
  header[0x14d] = checksum;
  return header;
}

function driveFile(overrides = {}) {
  return {
    id: "file_123-safe",
    name: "homebrew.gb",
    size: "512",
    md5Checksum: "a".repeat(32),
    mimeType: "application/octet-stream",
    trashed: false,
    owners: [{ permissionId: "drive-owner" }],
    capabilities: { canDownload: true },
    ...overrides,
  };
}

test("Drive import metadata requires the connected owner, supported extension, size and provider checksum", () => {
  const valid = validateDriveImportMetadata(driveFile(), "drive-owner");
  assert.equal(valid?.console, "gb");
  assert.equal(valid?.md5Checksum, "a".repeat(32));
  assert.equal(validateDriveImportMetadata(driveFile({ owners: [{ permissionId: "other" }] }), "drive-owner"), null);
  assert.equal(validateDriveImportMetadata(driveFile({ size: "900000001" }), "drive-owner"), null);
  assert.equal(validateDriveImportMetadata(driveFile({ name: "notes.pdf" }), "drive-owner"), null);
  assert.equal(validateDriveImportMetadata(driveFile({ mimeType: "application/vnd.google-apps.document" }), "drive-owner"), null);
  assert.equal(validateDriveImportMetadata(driveFile({ md5Checksum: undefined }), "drive-owner"), null);
  assert.equal(validateDriveImportMetadata(driveFile({ capabilities: { canDownload: false } }), "drive-owner"), null);
});

test("Picker selections are reduced to unique opaque file IDs", () => {
  assert.deepEqual(normalizePickerFileIds([{ id: "a_1" }, { id: "a_1" }, { id: "../private" }, { name: "ignored" }, { id: "B-2" }]), ["a_1", "B-2"]);
  assert.deepEqual(normalizePickerFileIds(null), []);
});

test("existing-file metadata validation does not require pixzer upload appProperties", () => {
  const file = driveFile();
  assert.equal(isOwnedDriveImportMetadata(file, {
    fileId: file.id, fileName: file.name, sizeBytes: 512, permissionId: "drive-owner", providerChecksum: file.md5Checksum,
  }), true);
  assert.equal(isOwnedDriveImportMetadata({ ...file, md5Checksum: "b".repeat(32) }, {
    fileId: file.id, fileName: file.name, sizeBytes: 512, permissionId: "drive-owner", providerChecksum: file.md5Checksum,
  }), false);
});

test("format detection verifies Game Boy headers and N64 byte-order signatures", () => {
  assert.equal(isRecognizedRomHeader(validGbHeader(), "gb"), true);
  assert.equal(isRecognizedRomHeader(validGbHeader(true), "gbc"), true);
  assert.equal(isRecognizedRomHeader(validGbHeader(), "gbc"), false);
  const bad = validGbHeader(); bad[0x14d] ^= 1;
  assert.equal(isRecognizedRomHeader(bad, "gb"), false);
  const n64 = new Uint8Array(0x200); n64.set([0x80, 0x37, 0x12, 0x40]);
  assert.equal(isRecognizedRomHeader(n64, "n64"), true);
  assert.equal(isRecognizedRomHeader(new Uint8Array(0x200), "n64"), false);
});

test("format detection validates GBA and DS header checksums", () => {
  const gba = new Uint8Array(0x200);
  gba.set(new TextEncoder().encode("HOMEBREW1234BPRE"), 0xa0);
  let gbaChecksum = 0;
  for (let i = 0xa0; i <= 0xbc; i++) gbaChecksum = (gbaChecksum + gba[i]) & 0xff;
  gba[0xbd] = (-gbaChecksum - 0x19) & 0xff;
  assert.equal(isRecognizedRomHeader(gba, "gba"), true);
  gba[0xbd] ^= 1;
  assert.equal(isRecognizedRomHeader(gba, "gba"), false);

  const nds = new Uint8Array(0x200);
  nds.set(new TextEncoder().encode("NTRJ"), 0x0c);
  let crc = 0xffff;
  for (let i = 0; i < 0x15e; i++) {
    crc ^= nds[i];
    for (let bit = 0; bit < 8; bit++) crc = (crc & 1) ? (crc >>> 1) ^ 0xa001 : crc >>> 1;
  }
  nds[0x15e] = crc & 0xff;
  nds[0x15f] = crc >>> 8;
  assert.equal(isRecognizedRomHeader(nds, "nds"), true);
  nds[0x15e] ^= 1;
  assert.equal(isRecognizedRomHeader(nds, "nds"), false);
});

test("imported library pointers are account- and file-scoped", () => {
  assert.equal(isImportedDriveObjectKey("google-drive-import/user-1/file-1", "user-1", "file-1"), true);
  assert.equal(isImportedDriveObjectKey("google-drive-import/user-1/file-1", "user-2", "file-1"), false);
  assert.equal(isImportedDriveObjectKey("google-drive/user-1/file-1", "user-1", "file-1"), false);
});
