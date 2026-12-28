import { createHash } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const packageRoot = path.resolve(
  process.argv[2] ?? path.dirname(fileURLToPath(import.meta.url)),
);
const publicRoot = path.join(packageRoot, "public");
const manifest = JSON.parse(
  await readFile(path.join(packageRoot, "bundle-manifest.json"), "utf8"),
);
const allowlist = JSON.parse(
  await readFile(path.join(packageRoot, "allowed-parent-origins.json"), "utf8"),
);
const expectedParents = [
  "https://pixzer.vercel.app",
  "https://pixzer-git-codex-browser-emulator-20261129-santi-bnts-projects.vercel.app",
];
const expectedCoreFiles = [
  "desmume2015-wasm.data",
  "desmume2015-legacy-wasm.data",
  "gambatte-wasm.data",
  "gambatte-legacy-wasm.data",
  "mgba-wasm.data",
  "mgba-legacy-wasm.data",
  "mupen64plus_next-wasm.data",
  "mupen64plus_next-legacy-wasm.data",
].sort();

if (manifest.distributionStatus !== "review-only-stop-ship-not-cleared")
  throw new Error("The local review package must retain its public-distribution stop-ship marker.");
if (JSON.stringify(allowlist.origins) !== JSON.stringify(expectedParents))
  throw new Error("Parent origin allowlist differs from the reviewed production and Preview origins.");
if (JSON.stringify(manifest.parentOrigins) !== JSON.stringify(expectedParents))
  throw new Error("Bundle manifest does not record the exact parent origin allowlist.");
if (
  JSON.stringify(manifest.cores) !==
  JSON.stringify(["desmume2015", "gambatte", "mgba", "mupen64plus_next", "sameboy"])
)
  throw new Error("Bundle manifest core set does not match the five app registry targets.");

const coreFiles = (await readdir(path.join(publicRoot, "data/cores")))
  .filter((file) => file.endsWith(".data"))
  .sort();
if (JSON.stringify(coreFiles) !== JSON.stringify(expectedCoreFiles))
  throw new Error("Unexpected or missing EmulatorJS core data file.");

async function walk(directory, prefix = "") {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(absolute, relative)));
    else if (entry.isFile()) files.push(relative);
    else throw new Error(`Unsupported package filesystem entry: ${relative}`);
  }
  return files;
}

const actualFiles = (await walk(publicRoot)).sort();
const manifestFiles = Object.keys(manifest.files).sort();
if (JSON.stringify(actualFiles) !== JSON.stringify(manifestFiles))
  throw new Error("Package file list does not match its generated integrity manifest.");

for (const relative of actualFiles) {
  if (/(?:^|\/)(?:roms?|bios|firmware|saves?)(?:\/|$)/i.test(relative))
    throw new Error(`Prohibited game or firmware resource in package: ${relative}`);
  if (/\.(?:gb|gbc|gba|nds|n64|z64|v64|sav|state)$/i.test(relative))
    throw new Error(`Prohibited game or save file in package: ${relative}`);
  const entry = manifest.files[relative];
  const bytes = await readFile(path.join(publicRoot, relative));
  const sha256 = createHash("sha256").update(bytes).digest("hex").toUpperCase();
  if (!entry || entry.bytes !== bytes.byteLength || entry.sha256 !== sha256)
    throw new Error(`Package integrity check failed: ${relative}`);
}

const config = JSON.parse(await readFile(path.join(packageRoot, "vercel.json"), "utf8"));
for (const route of ["/player-frame.html", "/sameboy-frame.html"]) {
  const rule = config.headers.find((item) => item.source === route);
  const csp = rule?.headers.find((item) => item.key === "Content-Security-Policy")?.value;
  if (!csp) throw new Error(`Missing frame CSP for ${route}`);
  const ancestors = csp.match(/frame-ancestors ([^;]+)/)?.[1]?.split(/\s+/);
  if (JSON.stringify(ancestors) !== JSON.stringify(["'self'", ...expectedParents]))
    throw new Error(`Unexpected frame-ancestors allowlist for ${route}`);
  if (csp.includes("*") || !csp.includes("object-src 'none'"))
    throw new Error(`Unsafe frame CSP for ${route}`);
}

for (const required of [
  "player-frame.html",
  "sameboy-frame.html",
  "sameboy-frame.mjs",
  "sameboy-frame.css",
  "sameboy/sameboy.js",
  "sameboy/sameboy.wasm",
  "sameboy/sameboy-runtime.mjs",
  "core-registry.json",
  "data/loader.js",
  "licenses/ASSET-PROVENANCE.md",
  "licenses/SameBoy-DISTRIBUTION.md",
]) {
  const details = await stat(path.join(publicRoot, required));
  if (!details.isFile() || details.size === 0)
    throw new Error(`Required review-package file is missing: ${required}`);
}

console.log(
  `Verified local player-origin review package: ${actualFiles.length} files, 4 EmulatorJS cores, SameBoy, exact parent allowlist; public distribution remains blocked by documented provenance/license review.`,
);
