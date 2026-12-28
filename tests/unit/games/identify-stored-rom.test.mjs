import assert from "node:assert/strict";
import { test } from "node:test";
import { identifyStoredRom, matchesLegacyConcatenatedPublisherTitle, preferredStoredRomTitle, shouldReplaceFilenameTitle } from "../../../src/lib/games/identify-stored-rom.mjs";

function ndsFixture() {
  const header = new Uint8Array(0x200);
  const enc = new TextEncoder();
  header.set(enc.encode("NDS HEADER"), 0);
  header.set(enc.encode("ABCE"), 0x0c);
  new DataView(header.buffer).setUint32(0x68, 0x7f00000, true);
  const banner = new Uint8Array(0x840);
  new DataView(banner.buffer).setUint16(0, 1, true);
  banner[0x20] = 0x11;
  banner[0x222] = 0x1f;
  const english = new TextEncoder();
  // UTF-16LE banner text, English title at language index 1.
  for (let i = 0; i < "The Real Game".length; i++) banner[0x240 + 0x100 + 2 * i] = english.encode("The Real Game")[i];
  return { header, banner };
}

test("identifies existing NDS title and embedded icon from only two small ranges", () => {
  const { header, banner } = ndsFixture();
  const result = identifyStoredRom(header, "nds", banner);
  assert.equal(result.gameCode, "ABCE");
  assert.equal(result.detectedTitle, "NDS HEADER");
  assert.equal(preferredStoredRomTitle(result), "The Real Game");
  assert.equal(result.icon.format, "nds-4bpp");
  assert.equal(result.icon.tiles.length, 1024);
});

test("missing or malformed banner falls back to header without throwing", () => {
  const { header } = ndsFixture();
  const result = identifyStoredRom(header, "nds");
  assert.equal(preferredStoredRomTitle(result), "NDS HEADER");
  assert.equal(result.icon, null);
  assert.equal(identifyStoredRom(new Uint8Array(20), "nds"), null);
});

test("empty internal icon is not exposed as a blank cover", () => {
  const { header, banner } = ndsFixture();
  banner.fill(0);
  new DataView(banner.buffer).setUint16(0, 1, true);
  const result = identifyStoredRom(header, "nds", banner);
  assert.equal(result.icon, null);
});

test("filename-derived titles update but custom titles are preserved", () => {
  assert.equal(shouldReplaceFilenameTitle("f8dc38ea.nds", "f8dc38ea.nds"), false);
  assert.equal(shouldReplaceFilenameTitle("f8dc38ea", "f8dc38ea.nds"), true);
  assert.equal(shouldReplaceFilenameTitle("My Favorite Game", "f8dc38ea.nds"), false);
  assert.equal(preferredStoredRomTitle({ bannerTitles: [], detectedTitle: "e".repeat(32) }), null);
});

test("legacy parser title with concatenated Nintendo publisher is proposed, not silently overwritten", () => {
  const previousMetadata = { bannerTitles: [{ language: "English", title: "Pokémon SoulSilverNintendo" }] };
  const parsedMetadata = { bannerTitles: [{ language: "English", title: "Pokémon SoulSilver", publisher: "Nintendo" }] };
  assert.equal(matchesLegacyConcatenatedPublisherTitle("Pokémon SoulSilverNintendo", previousMetadata, parsedMetadata), true);
  assert.equal(matchesLegacyConcatenatedPublisherTitle("My custom title", previousMetadata, parsedMetadata), false);
  assert.equal(matchesLegacyConcatenatedPublisherTitle("Pokémon SoulSilverNintendo", { bannerTitles: [] }, parsedMetadata), false);
  assert.equal(matchesLegacyConcatenatedPublisherTitle("Pokémon SoulSilverNintendo", previousMetadata,
    { bannerTitles: [{ language: "English", title: "Pokémon SoulSilver", publisher: "Game Freak" }] }), false);
});
