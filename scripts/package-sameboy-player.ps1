param(
  [string]$OutputDirectory = "artifacts/sameboy-build/deploy",
  [string]$AllowedParentOrigin = ""
)

$ErrorActionPreference = "Stop"
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$artifactsRoot = [IO.Path]::GetFullPath((Join-Path $repoRoot "artifacts/sameboy-build"))
$outputPath = [IO.Path]::GetFullPath((Join-Path $repoRoot $OutputDirectory))
if (-not $outputPath.StartsWith($artifactsRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
  throw "SameBoy package output must stay below artifacts/sameboy-build."
}

$parentOrigins = @()
if ($AllowedParentOrigin) {
  $parentUri = $null
  if (-not [Uri]::TryCreate($AllowedParentOrigin, [UriKind]::Absolute, [ref]$parentUri) -or
      $parentUri.Scheme -ne "https" -or $parentUri.UserInfo -or $parentUri.PathAndQuery -ne "/" -or $parentUri.Fragment -or
      $AllowedParentOrigin -cne $parentUri.GetLeftPart([UriPartial]::Authority)) {
    throw "AllowedParentOrigin must be exactly one HTTPS origin without path, credentials, query, or fragment."
  }
  $parentOrigins = @($AllowedParentOrigin)
} else {
  $allowlistPath = Join-Path $repoRoot "player-origin/allowed-parent-origins.json"
  $allowlist = Get-Content -LiteralPath $allowlistPath -Raw | ConvertFrom-Json
  if ($allowlist.schemaVersion -ne 1 -or -not ($allowlist.origins -is [array])) {
    throw "The reviewed player parent allowlist has an invalid schema."
  }
  $parentOrigins = @($allowlist.origins)
}

foreach ($origin in $parentOrigins) {
  $parentUri = $null
  if (-not [Uri]::TryCreate($origin, [UriKind]::Absolute, [ref]$parentUri) -or
      $parentUri.Scheme -ne "https" -or $parentUri.UserInfo -or $parentUri.PathAndQuery -ne "/" -or $parentUri.Fragment -or
      $origin -cne $parentUri.GetLeftPart([UriPartial]::Authority) -or $origin.Contains("*") ) {
    throw "Each parent allowlist entry must be one canonical HTTPS origin without credentials, path, query, fragment, or wildcard."
  }
}
if (($parentOrigins | Select-Object -Unique).Count -ne $parentOrigins.Count) {
  throw "The player parent allowlist must not contain duplicate origins."
}
$frameAncestors = "'self'" + $(if ($parentOrigins.Count) { " " + ($parentOrigins -join " ") } else { "" })

if (Test-Path -LiteralPath $outputPath) {
  throw "Refusing to replace existing SameBoy artifact: $outputPath. Choose a new OutputDirectory."
}
New-Item -ItemType Directory -Force -Path (Join-Path $outputPath "public/sameboy"), (Join-Path $outputPath "public/licenses") | Out-Null

$publicSource = Join-Path $repoRoot "player-origin/public"
$deployPublic = Join-Path $outputPath "public"
Copy-Item -LiteralPath (Join-Path $publicSource "sameboy-frame.html") -Destination $deployPublic
Copy-Item -LiteralPath (Join-Path $publicSource "sameboy-frame.mjs") -Destination $deployPublic
Copy-Item -LiteralPath (Join-Path $publicSource "sameboy-frame.css") -Destination $deployPublic
Copy-Item -LiteralPath (Join-Path $publicSource "sameboy/sameboy.js") -Destination (Join-Path $deployPublic "sameboy")
Copy-Item -LiteralPath (Join-Path $publicSource "sameboy/sameboy.wasm") -Destination (Join-Path $deployPublic "sameboy")
Copy-Item -LiteralPath (Join-Path $repoRoot "player-origin/sameboy-build/sameboy-runtime.mjs") -Destination (Join-Path $deployPublic "sameboy")
Copy-Item -LiteralPath (Join-Path $publicSource "licenses/SameBoy-MIT.txt") -Destination (Join-Path $deployPublic "licenses")
Copy-Item -LiteralPath (Join-Path $publicSource "licenses/libretro-API-MIT.txt") -Destination (Join-Path $deployPublic "licenses")
Copy-Item -LiteralPath (Join-Path $publicSource "licenses/Emscripten-LICENSE.txt") -Destination (Join-Path $deployPublic "licenses")
Copy-Item -LiteralPath (Join-Path $repoRoot "player-origin/sameboy-build/DISTRIBUTION.md") -Destination $outputPath
@{ schemaVersion = 1; origins = $parentOrigins } | ConvertTo-Json -Depth 3 | ForEach-Object {
  [IO.File]::WriteAllText((Join-Path $outputPath "allowed-parent-origins.json"), $_, [Text.UTF8Encoding]::new($false))
}

$contentSecurityPolicy = "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors $frameAncestors; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' blob:; media-src blob: data:; worker-src 'self' blob:; object-src 'none'"
$vercel = @{
  buildCommand = "node verify-bundle.mjs"
  outputDirectory = "public"
  framework = $null
  installCommand = "exit 0"
  headers = @(
    @{ source = "/(.*)"; headers = @(
      @{ key = "Content-Security-Policy"; value = $contentSecurityPolicy },
      @{ key = "Referrer-Policy"; value = "strict-origin" },
      @{ key = "X-Content-Type-Options"; value = "nosniff" },
      @{ key = "Cross-Origin-Resource-Policy"; value = "same-origin" },
      @{ key = "Permissions-Policy"; value = "gamepad=(self), fullscreen=(self), screen-wake-lock=(self), camera=(), microphone=(), geolocation=()" },
      @{ key = "Cache-Control"; value = "public, max-age=300" }
    ) },
    @{ source = "/sameboy/sameboy.wasm"; headers = @(@{ key = "Content-Type"; value = "application/wasm" }) },
    @{ source = "/(.*)\.mjs"; headers = @(@{ key = "Content-Type"; value = "text/javascript; charset=utf-8" }) }
  )
}
 [IO.File]::WriteAllText(
  (Join-Path $outputPath "vercel.json"),
  ($vercel | ConvertTo-Json -Depth 8),
  [Text.UTF8Encoding]::new($false)
)
@{
  name = "pixzer-player-origin-sameboy"
  version = "0.1.0"
  private = $true
  scripts = @{ build = "node verify-bundle.mjs" }
} | ConvertTo-Json -Depth 4 | ForEach-Object {
  [IO.File]::WriteAllText(
    (Join-Path $outputPath "package.json"),
    $_,
    [Text.UTF8Encoding]::new($false)
  )
}

$verifyScript = @'
import { createHash } from "node:crypto";
import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";

const root = path.resolve("public");
const expected = new Map([
  ["sameboy-frame.css", [473, "67F39808DB8EBF08C6A8DB4D25B60E484F3FCACF5DC4BEC339478101A32C6E91"]],
  ["sameboy-frame.html", [566, "E027196D8A021AA144D0799D26A7E7838F3EEE817EF5AA35A5D71D535F49A3B8"]],
  ["sameboy-frame.mjs", [6081, "15DEB4F3F8F88CA155E6ACDB1DE0571BB98A23BD9403C5E7AC9D0CC6A9CB2689"]],
  ["licenses/Emscripten-LICENSE.txt", [5091, "2FD38DC06E484CDD7A3F1E2F6577F5D53062052A2FD85131B56B89FBD673731C"]],
  ["licenses/libretro-API-MIT.txt", [1067, "76232B428BF62BE79E63AAD10115DA3628B04E689F49E4FDE81FCF748D414F65"]],
  ["licenses/SameBoy-MIT.txt", [1490, "31605270C082B208BFE4E5AACDB4AE1179A9CE861D96F685ECF4606B0ADE83B6"]],
  ["sameboy/sameboy-runtime.mjs", [7003, "5C7F6DCB52450A100EAD2F5AD564B5891F2752DE9A25B8031AC8C3AD3110B461"]],
  ["sameboy/sameboy.js", [63877, "E5A681836379E38277D341B882DEE36E4B00001E388EC9EFA8246D067695DDC3"]],
  ["sameboy/sameboy.wasm", [233990, "C596516078D861D64A7004A2BD8A0CABD94C724F74D4BFBD767914DDE4A6930B"]],
]);
for (const [relative, [size, sha256]] of expected) {
  const bytes = await readFile(path.join(root, relative));
  if (bytes.byteLength !== size || createHash("sha256").update(bytes).digest("hex").toUpperCase() !== sha256) throw new Error(`Integrity check failed: ${relative}`);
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
'@
[IO.File]::WriteAllText(
  (Join-Path $outputPath "verify-bundle.mjs"),
  $verifyScript,
  [Text.UTF8Encoding]::new($false)
)
Write-Output "Created isolated SameBoy package at $outputPath"
Write-Output "Parent origins: $($parentOrigins -join ', ')"
