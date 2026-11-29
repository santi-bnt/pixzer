import assert from "node:assert/strict";
import test from "node:test";
import { parseRomMetadata } from "../../../src/lib/games/rom-metadata.mjs";
import { matchCommercialGame } from "../../../src/lib/games/match-commercial-game.mjs";
import { fingerprintBlob } from "../../../src/lib/games/fingerprint.mjs";

test("GB and GBC internal titles are read from the cartridge header", () => {
  const header = new Uint8Array(0x150);
  header.set(new TextEncoder().encode("POCKET TEST"), 0x134);
  header.set(new TextEncoder().encode("MFG1"), 0x13f);
  header[0x143] = 0x80;
  header[0x14a] = 1;
  header[0x14c] = 3;
  assert.equal(parseRomMetadata(header, "gb")?.detectedTitle, "POCKET TEST");
  assert.equal(parseRomMetadata(header, "gbc")?.detectedTitle, "POCKET TEST");
  assert.equal(parseRomMetadata(header, "gbc")?.region, "International");
  assert.equal(parseRomMetadata(header, "gbc")?.version, "3");
});

test("GBA internal title and game code are extracted", () => {
  const header = new Uint8Array(0xc0);
  header.set(new TextEncoder().encode("HOME TEST"), 0xa0);
  header.set(new TextEncoder().encode("HTST"), 0xac);
  header[0xb0] = 0x45;
  header[0xbc] = 1;
  const result = parseRomMetadata(header, "gba");
  assert.equal(result?.detectedTitle, "HOME TEST");
  assert.equal(result?.gameCode, "HTST");
  assert.equal(result?.version, "1");
});

test("Nintendo DS title, code and localized banner title are parsed", () => {
  const rom = new Uint8Array(0x200 + 0x840);
  rom.set(new TextEncoder().encode("INTERNAL DS"), 0);
  rom.set(new TextEncoder().encode("ABCE"), 0xc);
  rom[0x1d] = 0;
  rom[0xf] = "E".charCodeAt(0);
  rom[0x1e] = 4;
  new DataView(rom.buffer).setUint32(0x68, 0x200, true);
  new DataView(rom.buffer).setUint16(0x200, 1, true);
  const bannerTitle = new TextEncoder().encode("Banner title");
  for (let index = 0; index < bannerTitle.length; index++) rom.set([bannerTitle[index], 0], 0x200 + 0x240 + index * 2);
  const result = parseRomMetadata(rom, "nds");
  assert.equal(result?.detectedTitle, "INTERNAL DS");
  assert.equal(result?.gameCode, "ABCE");
  assert.equal(result?.region, "North America");
  assert.equal(result?.bannerTitles[0]?.title, "Banner title");
  assert.equal(result?.icon?.format, "nds-4bpp");
});

test("Nintendo DS banner line breaks keep the game title separate from its publisher", () => {
  const rom = new Uint8Array(0x200 + 0x840);
  rom.set(new TextEncoder().encode("POKEMON SOUL"), 0);
  rom.set(new TextEncoder().encode("IPGE"), 0xc);
  rom[0xf] = "E".charCodeAt(0);
  new DataView(rom.buffer).setUint32(0x68, 0x200, true);
  new DataView(rom.buffer).setUint16(0x200, 1, true);
  const bannerText = Buffer.from("Pokémon SoulSilver\nNintendo", "utf16le");
  rom.set(bannerText, 0x200 + 0x240);
  const result = parseRomMetadata(rom, "nds");
  assert.equal(result?.bannerTitles[0]?.title, "Pokémon SoulSilver");
  assert.equal(result?.bannerTitles[0]?.publisher, "Nintendo");
  assert.equal(result?.gameCode, "IPGE");
  assert.equal(result?.region, "North America");
  const candidate = { id: "verified-candidate", title: "Pokémon SoulSilver Version", platforms: ["Nintendo DS"], releaseRegions: [2] };
  assert.equal(matchCommercialGame(result, "nds", [candidate])?.title, "Pokémon SoulSilver Version");
  assert.equal(matchCommercialGame(result, "nds", [{ ...candidate, releaseRegions: [1] }]), null);
  assert.equal(matchCommercialGame(result, "gba", [candidate]), null);
  assert.equal(matchCommercialGame(result, "nds", [candidate, { ...candidate, id: "ambiguous" }]), null);
});

test("N64 byte-swapped headers retain a readable internal title", () => {
  const z64 = new Uint8Array(0x40);
  z64.set([0x80, 0x37, 0x12, 0x40]);
  z64.set(new TextEncoder().encode("N64 HOME TEST"), 0x20);
  z64[0x3e] = "E".charCodeAt(0);
  const result = parseRomMetadata(z64, "n64");
  assert.equal(result?.detectedTitle, "N64 HOME TEST");
  assert.equal(result?.region, "North America");
});

test("content fingerprints deduplicate identical bytes independent of filename and separate modified ROMs", async () => {
  const content = new TextEncoder().encode("synthetic authorized homebrew bytes");
  const sameContentDifferentName = new Uint8Array(content);
  const modified = new Uint8Array(content);
  modified[modified.length - 1] ^= 1;
  const first = await fingerprintBlob(new Blob([content]));
  const duplicate = await fingerprintBlob(new Blob([sameContentDifferentName]));
  const different = await fingerprintBlob(new Blob([modified]));
  assert.deepEqual(duplicate, first);
  assert.notEqual(different.sha256, first.sha256);
  assert.notEqual(different.md5, first.md5);
});

test("same file name does not imply a duplicate", async () => {
  const a = await fingerprintBlob(new Blob([new Uint8Array([1, 2, 3])]));
  const b = await fingerprintBlob(new Blob([new Uint8Array([1, 2, 4])]));
  assert.notEqual(a.sha256, b.sha256);
});

test("incomplete metadata remains representable without inventing a title", () => {
  assert.equal(parseRomMetadata(new Uint8Array(0x100), "nds")?.detectedTitle, "");
});
