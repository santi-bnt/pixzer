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

async function json(path) {
  return JSON.parse(await text(path));
}

test("player assets load only from the dedicated local origin", async () => {
  const [frame, loader, runtime, vercelConfig] = await Promise.all([
    text("player-frame.html"),
    text("data/loader.js"),
    text("data/src/emulator.js"),
    readFile(
      new URL("../../../player-origin/vercel.json", import.meta.url),
      "utf8",
    ),
  ]);
  assert.match(frame, /new URL\("\/data\/", window\.location\.origin\)/);
  assert.match(frame, /EJS\.EJS_DEBUG_XX = true/);
  assert.match(frame, /EJS\.EJS_AdUrl = ""/);
  assert.doesNotMatch(frame, /cdn\.emulatorjs\.org|EJS\.EJS_core = "melonds"/i);
  assert.match(frame, /core-registry\.json/);
  assert.match(frame, /expectedCore\.core !== message\.core/);
  assert.match(frame, /EJS\.EJS_noAutoFocus = false/);
  assert.doesNotMatch(loader, /cdn\.emulatorjs\.org/);
  assert.doesNotMatch(runtime, /fetch\(["']https:\/\/cdn\.emulatorjs\.org/);
  assert.doesNotMatch(runtime, /downloadFile\(`https:\/\/cdn\.emulatorjs\.org/);
  assert.match(vercelConfig, /connect-src 'self' blob:/);
  assert.doesNotMatch(vercelConfig, /script-src[^\n]*https?:/);
});

test("pinned DeSmuME core assets and license notices match reviewed hashes", async () => {
  assert.equal(
    await digest("data/cores/desmume2015-wasm.data"),
    "6F45DA7F37007C0A69B7D91490B43E8294D4D642D1CC4AC999B341416F1CE13F",
  );
  assert.equal(
    await digest("data/cores/desmume2015-legacy-wasm.data"),
    "BA82A44D33C8916F001F023DE42FF1F6D5324A62CD767919F40843D1D007BB58",
  );
  assert.match(
    await text("licenses/EmulatorJS-GPL-3.0.txt"),
    /GNU GENERAL PUBLIC LICENSE/i,
  );
  assert.match(
    await text("licenses/DeSmuME-2015-GPL-2.0.txt"),
    /GNU GENERAL PUBLIC LICENSE/i,
  );
  const report = JSON.parse(await text("data/cores/reports/desmume2015.json"));
  assert.equal(report.core, "desmume2015");
  assert.equal(report.options.defaultWebGL2, true);
});

test("all five console mappings are explicit and player/app registries agree", async () => {
  const app = await json("../../src/features/emulator/core-registry.json");
  const player = await json("core-registry.json");
  assert.deepEqual(player, app);
  assert.deepEqual(Object.keys(player).sort(), [
    "gb",
    "gba",
    "gbc",
    "n64",
    "nds",
  ]);
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(player).map(([id, value]) => [
        id,
        [value.core, value.controlScheme],
      ]),
    ),
    {
      gb: ["gambatte", "gb"],
      gbc: ["gambatte", "gb"],
      gba: ["mgba", "gba"],
      nds: ["desmume2015", "nds"],
      n64: ["mupen64plus_next", "n64"],
    },
  );
});

test("configured extra core assets are pinned and remain same-origin only", async () => {
  const hashes = {
    "data/cores/gambatte-wasm.data":
      "AD67C7BF57F8F8B62606048E6EA498AFAC5B5ABC76AD8DE5F9DFC2A6719374BB",
    "data/cores/gambatte-legacy-wasm.data":
      "940A7381D51223C0BE0C0F98D1A988D42CC98D03C27B392CBD29CB9F357B5F62",
    "data/cores/mgba-wasm.data":
      "01FCAF6D4296EF1DB6676E0C69400C4474E24572D0B2B99CC097E4AE885E02D7",
    "data/cores/mgba-legacy-wasm.data":
      "E300D2F368C82BF61D77C972C36E367CF16408EC3D50BEEDE080337519A3D696",
    "data/cores/mupen64plus_next-wasm.data":
      "2DA1CBCE9FDA395E3AE83CA5787353BAA159142D45EF3EA90F108B92524F76CC",
    "data/cores/mupen64plus_next-legacy-wasm.data":
      "425072F4BF94EEC02633CBE9B84F47D6803DC0EC1B3C3B8DE3EBBD2EB5617C3F",
  };
  for (const [path, expected] of Object.entries(hashes))
    assert.equal(await digest(path), expected, path);
  const reportNames = ["gambatte", "mgba", "mupen64plus_next"];
  for (const name of reportNames)
    assert.equal((await json(`data/cores/reports/${name}.json`)).core, name);
  assert.match(
    await text("licenses/Gambatte-COPYING.txt"),
    /GNU GENERAL PUBLIC LICENSE/i,
  );
  assert.match(
    await text("licenses/mGBA-MPL-2.0.txt"),
    /Mozilla Public License Version 2\.0/i,
  );
  assert.match(
    await text("licenses/Mupen64Plus-Next-GPL-2.0.txt"),
    /GNU GENERAL PUBLIC LICENSE/i,
  );
  const emulatorRuntime = await text("data/src/emulator.js");
  assert.match(emulatorRuntime, /"n64" === this\.getControlScheme\(\)/);
  assert.match(emulatorRuntime, /"nds" === this\.getControlScheme\(\)/);
  assert.match(emulatorRuntime, /"gba" === this\.getControlScheme\(\)/);
  assert.match(emulatorRuntime, /"gb" === this\.getControlScheme\(\)/);
});
