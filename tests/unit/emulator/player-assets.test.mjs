import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

const root = new URL("../../../player-origin/public/", import.meta.url);

async function text(path) {
  return readFile(new URL(path, root), "utf8");
}

async function digest(path) {
  const bytes = await readFile(new URL(path, root));
  return createHash("sha256").update(bytes).digest("hex").toUpperCase();
}

test("player assets load only from the dedicated local origin", async () => {
  const [frame, loader, runtime, vercelConfig] = await Promise.all([
    text("nds-frame.html"), text("data/loader.js"), text("data/src/emulator.js"),
    readFile(new URL("../../../player-origin/vercel.json", import.meta.url), "utf8"),
  ]);
  assert.match(frame, /new URL\("\/data\/", window\.location\.origin\)/);
  assert.match(frame, /EJS\.EJS_DEBUG_XX = true/);
  assert.match(frame, /EJS\.EJS_AdUrl = ""/);
  assert.doesNotMatch(frame, /cdn\.emulatorjs\.org|EJS\.EJS_core = "melonds"/i);
  assert.doesNotMatch(loader, /cdn\.emulatorjs\.org/);
  assert.doesNotMatch(runtime, /fetch\(["']https:\/\/cdn\.emulatorjs\.org/);
  assert.doesNotMatch(runtime, /downloadFile\(`https:\/\/cdn\.emulatorjs\.org/);
  assert.match(vercelConfig, /connect-src 'self' blob:/);
  assert.doesNotMatch(vercelConfig, /script-src[^\n]*https?:/);
});

test("pinned DeSmuME core assets and license notices match reviewed hashes", async () => {
  assert.equal(await digest("data/cores/desmume2015-wasm.data"), "6F45DA7F37007C0A69B7D91490B43E8294D4D642D1CC4AC999B341416F1CE13F");
  assert.equal(await digest("data/cores/desmume2015-legacy-wasm.data"), "BA82A44D33C8916F001F023DE42FF1F6D5324A62CD767919F40843D1D007BB58");
  assert.match(await text("licenses/EmulatorJS-GPL-3.0.txt"), /GNU GENERAL PUBLIC LICENSE/i);
  assert.match(await text("licenses/DeSmuME-2015-GPL-2.0.txt"), /GNU GENERAL PUBLIC LICENSE/i);
  const report = JSON.parse(await text("data/cores/reports/desmume2015.json"));
  assert.equal(report.core, "desmume2015");
  assert.equal(report.options.defaultWebGL2, true);
});
