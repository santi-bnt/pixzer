import { createHash } from "node:crypto";
import { cp, mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourcePublic = path.join(repoRoot, "player-origin/public");
const outputRoot = path.join(repoRoot, "artifacts/sameboy-build/player-origin-review");
const publicRoot = path.join(outputRoot, "public");
const allowlistPath = path.join(repoRoot, "player-origin/allowed-parent-origins.json");
const runtimeCoreHashes = {
  "desmume2015-wasm.data": "6F45DA7F37007C0A69B7D91490B43E8294D4D642D1CC4AC999B341416F1CE13F",
  "desmume2015-legacy-wasm.data": "BA82A44D33C8916F001F023DE42FF1F6D5324A62CD767919F40843D1D007BB58",
  "gambatte-wasm.data": "AD67C7BF57F8F8B62606048E6EA498AFAC5B5ABC76AD8DE5F9DFC2A6719374BB",
  "gambatte-legacy-wasm.data": "940A7381D51223C0BE0C0F98D1A988D42CC98D03C27B392CBD29CB9F357B5F62",
  "mgba-wasm.data": "01FCAF6D4296EF1DB6676E0C69400C4474E24572D0B2B99CC097E4AE885E02D7",
  "mgba-legacy-wasm.data": "E300D2F368C82BF61D77C972C36E367CF16408EC3D50BEEDE080337519A3D696",
  "mupen64plus_next-wasm.data": "2DA1CBCE9FDA395E3AE83CA5787353BAA159142D45EF3EA90F108B92524F76CC",
  "mupen64plus_next-legacy-wasm.data": "425072F4BF94EEC02633CBE9B84F47D6803DC0EC1B3C3B8DE3EBBD2EB5617C3F",
};
const sameBoyHashes = {
  "sameboy/sameboy.js": "E5A681836379E38277D341B882DEE36E4B00001E388EC9EFA8246D067695DDC3",
  "sameboy/sameboy.wasm": "C596516078D861D64A7004A2BD8A0CABD94C724F74D4BFBD767914DDE4A6930B",
  "sameboy/sameboy-runtime.mjs": "5575F0694787EFD47CDF5B5F461F4B35E960464789C8A2E21039FC6AF9D11919",
};

try {
  await stat(outputRoot);
  throw new Error(`Refusing to overwrite existing local artifact: ${outputRoot}`);
} catch (error) {
  if (error?.code !== "ENOENT") throw error;
}

const registry = JSON.parse(
  await readFile(path.join(repoRoot, "src/features/emulator/core-registry.json"), "utf8"),
);
const publicRegistry = JSON.parse(
  await readFile(path.join(sourcePublic, "core-registry.json"), "utf8"),
);
if (JSON.stringify(registry) !== JSON.stringify(publicRegistry))
  throw new Error("Player and app core registries differ.");

const configuredCores = [...new Set(Object.values(registry).map((entry) => entry.core))].sort();
const expectedCores = ["desmume2015", "gambatte", "mgba", "mupen64plus_next"].sort();
if (JSON.stringify(configuredCores) !== JSON.stringify(expectedCores))
  throw new Error("Refusing to package an unexpected EmulatorJS core set.");

const allowlist = JSON.parse(await readFile(allowlistPath, "utf8"));
if (
  allowlist.schemaVersion !== 1 ||
  !Array.isArray(allowlist.origins) ||
  allowlist.origins.length !== 2 ||
  allowlist.origins.some((origin) => {
    try {
      const parsed = new URL(origin);
      return parsed.protocol !== "https:" || parsed.origin !== origin || origin.includes("*");
    } catch {
      return true;
    }
  })
)
  throw new Error("Player parent allowlist must contain exactly two canonical HTTPS origins.");

await mkdir(path.join(publicRoot, "sameboy"), { recursive: true });
await mkdir(path.join(publicRoot, "licenses"), { recursive: true });
for (const file of [
  "player-frame.html",
  "sameboy-frame.html",
  "sameboy-frame.mjs",
  "sameboy-frame.css",
  "core-registry.json",
]) {
  await cp(path.join(sourcePublic, file), path.join(publicRoot, file));
}
await cp(path.join(sourcePublic, "data"), path.join(publicRoot, "data"), { recursive: true });
await cp(path.join(sourcePublic, "licenses"), path.join(publicRoot, "licenses"), { recursive: true });
for (const file of Object.keys(sameBoyHashes)) {
  const destination = path.join(publicRoot, file);
  await mkdir(path.dirname(destination), { recursive: true });
  const source = file === "sameboy/sameboy-runtime.mjs"
    ? path.join(repoRoot, "player-origin/sameboy-build/sameboy-runtime.mjs")
    : path.join(sourcePublic, file);
  await cp(source, destination);
}
await cp(
  path.join(repoRoot, "player-origin/ASSET-PROVENANCE.md"),
  path.join(publicRoot, "licenses/ASSET-PROVENANCE.md"),
);
await cp(
  path.join(repoRoot, "player-origin/sameboy-build/DISTRIBUTION.md"),
  path.join(publicRoot, "licenses/SameBoy-DISTRIBUTION.md"),
);

const coreDirectory = path.join(publicRoot, "data/cores");
const actualCoreFiles = (await readdir(coreDirectory)).filter((file) => file.endsWith(".data")).sort();
const expectedCoreFiles = Object.keys(runtimeCoreHashes).sort();
if (JSON.stringify(actualCoreFiles) !== JSON.stringify(expectedCoreFiles))
  throw new Error("Runtime core file list differs from the pinned four-console allowlist.");

const sourceHashes = { ...runtimeCoreHashes, ...sameBoyHashes };
for (const [relative, expectedHash] of Object.entries(sourceHashes)) {
  const bytes = await readFile(path.join(publicRoot, relative.includes("sameboy/") ? relative : `data/cores/${relative}`));
  const actualHash = createHash("sha256").update(bytes).digest("hex").toUpperCase();
  if (actualHash !== expectedHash) throw new Error(`Pinned asset hash mismatch: ${relative}`);
}

const ancestors = ["'self'", ...allowlist.origins].join(" ");
const ejsCsp = `default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors ${ancestors}; script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src blob: data:; connect-src 'self' blob:; worker-src 'self' blob:; object-src 'none'`;
const sameBoyCsp = `default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors ${ancestors}; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; media-src blob: data:; connect-src 'self' blob:; worker-src 'self' blob:; object-src 'none'`;
const securityHeaders = [
  { key: "Referrer-Policy", value: "strict-origin" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  { key: "Permissions-Policy", value: "gamepad=(self), fullscreen=(self), screen-wake-lock=(self), camera=(), microphone=(), geolocation=()" },
];
const vercelConfig = {
  buildCommand: "node verify-bundle.mjs",
  outputDirectory: "public",
  framework: null,
  installCommand: "exit 0",
  headers: [
    { source: "/player-frame.html", headers: [{ key: "Content-Security-Policy", value: ejsCsp }, ...securityHeaders] },
    { source: "/sameboy-frame.html", headers: [{ key: "Content-Security-Policy", value: sameBoyCsp }, ...securityHeaders] },
    { source: "/data/(.*)", headers: [{ key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=86400" }, { key: "X-Content-Type-Options", value: "nosniff" }] },
    { source: "/sameboy/sameboy.wasm", headers: [{ key: "Content-Type", value: "application/wasm" }] },
    { source: "/(.*)\\.mjs", headers: [{ key: "Content-Type", value: "text/javascript; charset=utf-8" }] },
  ],
};

await writeFile(path.join(outputRoot, "vercel.json"), `${JSON.stringify(vercelConfig, null, 2)}\n`);
await writeFile(path.join(outputRoot, "allowed-parent-origins.json"), `${JSON.stringify(allowlist, null, 2)}\n`);
await writeFile(path.join(outputRoot, "verify-bundle.mjs"), await readFile(path.join(repoRoot, "scripts/verify-player-origin-bundle.mjs"), "utf8"));

async function walk(directory, prefix = "") {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(absolute, relative)));
    else if (entry.isFile()) files.push(relative);
  }
  return files.sort();
}
const manifestFiles = {};
for (const relative of await walk(publicRoot)) {
  const bytes = await readFile(path.join(publicRoot, relative));
  manifestFiles[relative] = {
    bytes: bytes.byteLength,
    sha256: createHash("sha256").update(bytes).digest("hex").toUpperCase(),
  };
}
const manifest = {
  formatVersion: 1,
  distributionStatus: "review-only-stop-ship-not-cleared",
  parentOrigins: allowlist.origins,
  cores: [...configuredCores, "sameboy"],
  files: manifestFiles,
};
await writeFile(path.join(outputRoot, "bundle-manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);

const verify = spawnSync(process.execPath, [path.join(outputRoot, "verify-bundle.mjs")], {
  cwd: outputRoot,
  encoding: "utf8",
});
if (verify.status !== 0) throw new Error(verify.stderr || verify.stdout || "Bundle verification failed.");
process.stdout.write(`${verify.stdout}\n`);
process.stdout.write(`Local review package written to ${outputRoot}. Do not deploy publicly until the documented source-provenance and license stop-ship is cleared.\n`);
