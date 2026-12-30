import { createHash } from "node:crypto";
import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";

const root = path.resolve("public");
const expected = new Map([
  ["sameboy-frame.css", [1711, "5B91333D9E13ED0E7A7EC7FF1C158CC4265861946127E7592BA4B9D989B7FE20"]],
  ["sameboy-frame.html", [805, "6AB3A826D460B4CEAF1196A89BC4A7F9E371A33D0F381E05CD1390797AD91D65"]],
  ["sameboy-frame.mjs", [16250, "BB181EBA24620618EAD153D13B6CA0897666B21A8817AB7C53C76D2AED3D0D64"]],
  ["licenses/Emscripten-LICENSE.txt", [5091, "2FD38DC06E484CDD7A3F1E2F6577F5D53062052A2FD85131B56B89FBD673731C"]],
  ["licenses/libretro-API-MIT.txt", [1067, "76232B428BF62BE79E63AAD10115DA3628B04E689F49E4FDE81FCF748D414F65"]],
  ["licenses/SameBoy-MIT.txt", [1490, "31605270C082B208BFE4E5AACDB4AE1179A9CE861D96F685ECF4606B0ADE83B6"]],
  ["sameboy/sameboy-runtime.mjs", [10329, "00465E21AD78C10430B22A7A95827E50DF162CB6ED81C0A58021B65AAB4E06BF"]],
  ["sameboy/sameboy.js", [63877, "E5A681836379E38277D341B882DEE36E4B00001E388EC9EFA8246D067695DDC3"]],
  ["sameboy/sameboy.wasm", [233984, "16FD5338BC802B1428B0DD6BCED536EBB3291E0B67B0A3669221F4C671A9D27B"]],
]);
for (const [relative, [size, sha256]] of expected) {
  const bytes = await readFile(path.join(root, relative));
  const actualSha256 = createHash("sha256").update(bytes).digest("hex").toUpperCase();
  if (bytes.byteLength !== size || actualSha256 !== sha256) throw new Error(`Integrity check failed: ${relative} (${bytes.byteLength}/${size} bytes, ${actualSha256}/${sha256})`);
}
for (const relative of ["sameboy-frame.html", "sameboy-frame.mjs", "sameboy-frame.css", "sameboy/sameboy-runtime.mjs", "licenses/SameBoy-MIT.txt", "licenses/libretro-API-MIT.txt", "licenses/Emscripten-LICENSE.txt"]) {
  const details = await stat(path.join(root, relative));
  if (!details.isFile() || details.size === 0) throw new Error(`Required file is missing or empty: ${relative}`);
}
async function walk(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    files.push(...(entry.isDirectory() ? await walk(absolute) : [path.relative(root, absolute).split(path.sep).join("/")]));
  }
  return files;
}
const files = await walk(root);
const allowedFiles = [...expected.keys()].sort();
files.sort();
if (JSON.stringify(files) !== JSON.stringify(allowedFiles)) throw new Error("The deploy bundle must contain exactly the nine approved files.");
if (files.some((file) => /\.(?:gb|gbc|gba|nds|z64|n64|rom|bin)$/i.test(file))) throw new Error("ROM or firmware file found in deploy bundle.");
if (files.some((file) => /gambatte|mgba|desmume|mupen|emulatorjs/i.test(file))) throw new Error("Blocked core/runtime found in deploy bundle.");
const allowedParents = JSON.parse(await readFile(path.join(path.dirname(root), "allowed-parent-origins.json"), "utf8"));
if (allowedParents.schemaVersion !== 1 || !Array.isArray(allowedParents.origins) || allowedParents.origins.length > 2) throw new Error("Invalid parent-origin allowlist.");
const vercelConfig = JSON.parse(await readFile(path.join(path.dirname(root), "vercel.json"), "utf8"));
const csp = vercelConfig.headers.find((rule) => rule.source === "/(.*)")?.headers.find((header) => header.key === "Content-Security-Policy")?.value;
const ancestors = csp?.match(/frame-ancestors ([^;]+)/)?.[1]?.split(/\s+/);
if (JSON.stringify(ancestors) !== JSON.stringify(["'self'", ...allowedParents.origins]) || csp.includes("*")) throw new Error("CSP frame-ancestors does not match the exact allowlist.");
console.log(`Verified isolated SameBoy package: ${files.length} static files, exact frame-ancestors; no ROM, firmware, or other core.`);
