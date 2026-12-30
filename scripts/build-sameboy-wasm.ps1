param(
  [string]$OutputDirectory = "artifacts/sameboy-build/repro-output"
)

$ErrorActionPreference = "Stop"
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$outputPath = [IO.Path]::GetFullPath((Join-Path $repoRoot $OutputDirectory))
if (-not $outputPath.StartsWith($repoRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
  throw "Build output must stay inside the pixzer repository."
}
$containerOutput = "/work/$($OutputDirectory -replace '\\', '/')/build-output"
New-Item -ItemType Directory -Force -Path $outputPath | Out-Null
docker build --pull=false --tag pixzer-sameboy-builder:emsdk-3.1.64 --file (Join-Path $repoRoot "player-origin/sameboy-build/Dockerfile") $repoRoot
if ($LASTEXITCODE -ne 0) { throw "Pinned Emscripten builder image failed to build." }

$containerScript = @'
set -euo pipefail
rm -rf /tmp/pixzer-sameboy
git clone --filter=blob:none --no-checkout https://github.com/LIJI32/SameBoy.git /tmp/pixzer-sameboy
git -C /tmp/pixzer-sameboy checkout --detach 208ba4afabffab9edde416f2dbb8ae459e34adb8
test "$(git -C /tmp/pixzer-sameboy rev-parse HEAD)" = "208ba4afabffab9edde416f2dbb8ae459e34adb8"
# The upstream libretro frontend asks SameBoy for one sample every two CPU
# clocks (~2.097 MHz). That exceeds browser AudioBuffer rates and our bounded
# bridge buffer. Ask SameBoy's own APU resampler for standard 48 kHz PCM.
test "$(grep -c 'GB_set_sample_rate(&gameboy\[i\], GB_get_clock_rate(&gameboy\[i\]) / 2);' /tmp/pixzer-sameboy/libretro/libretro.c)" = 1
sed -i 's/GB_set_sample_rate(&gameboy\[i\], GB_get_clock_rate(&gameboy\[i\]) \/ 2);/GB_set_sample_rate(\&gameboy[i], 48000);/' /tmp/pixzer-sameboy/libretro/libretro.c
grep -q 'GB_set_sample_rate(&gameboy\[i\], 48000);' /tmp/pixzer-sameboy/libretro/libretro.c
emcc --version
make -C /tmp/pixzer-sameboy bootroms
make -C /tmp/pixzer-sameboy -j2 libretro CC=emcc platform=emscripten SHARED=-shared
cp /tmp/pixzer-sameboy/build/bin/sameboy_libretro_emscripten.bc /tmp/sameboy-core.o
mkdir -p /work/out
emcc -O2 -s ENVIRONMENT=web -s ALLOW_MEMORY_GROWTH=1 -s INITIAL_MEMORY=16777216 -s EXIT_RUNTIME=0 -s EXPORTED_FUNCTIONS='["_pz_init","_pz_load","_pz_run","_pz_set_buttons","_pz_polled_buttons","_pz_width","_pz_height","_pz_pixels","_pz_audio_frames","_pz_audio_rate","_pz_audio","_pz_state_size","_pz_save","_pz_restore","_pz_reset","_pz_unload","_pz_deinit","_pz_battery_ptr","_pz_battery_size","_pz_restore_battery","_malloc","_free"]' -s EXPORTED_RUNTIME_METHODS='["cwrap"]' /work/player-origin/sameboy-build/pixzer-libretro-bridge.c /tmp/sameboy-core.o -I/tmp/pixzer-sameboy/libretro -o /work/out/sameboy.js
cp /work/player-origin/sameboy-build/sameboy-runtime.mjs /work/out/sameboy-runtime.mjs
sha256sum /work/out/sameboy.js /work/out/sameboy.wasm /work/out/sameboy-runtime.mjs
'@

$containerScript = $containerScript.Replace("/work/out", $containerOutput)
# PowerShell here-strings are CRLF on Windows. Bash running in the Linux
# container treats the carriage return at `set -euo pipefail` as part of the
# option and exits before the pinned source build starts.
$containerScript = $containerScript.Replace("`r`n", "`n")
$encodedScript = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($containerScript))
$dockerCommand = "echo '$encodedScript' | base64 -d | bash"
docker run --rm --volume "${repoRoot}:/work" --workdir /work --entrypoint bash pixzer-sameboy-builder:emsdk-3.1.64 -lc $dockerCommand
if ($LASTEXITCODE -ne 0) { throw "SameBoy Emscripten compilation failed." }
Copy-Item -LiteralPath (Join-Path $outputPath "build-output/sameboy.js") -Destination (Join-Path $outputPath "sameboy.js") -Force
Copy-Item -LiteralPath (Join-Path $outputPath "build-output/sameboy.wasm") -Destination (Join-Path $outputPath "sameboy.wasm") -Force
Copy-Item -LiteralPath (Join-Path $outputPath "build-output/sameboy-runtime.mjs") -Destination (Join-Path $outputPath "sameboy-runtime.mjs") -Force
Remove-Item -LiteralPath (Join-Path $outputPath "build-output") -Recurse -Force

Get-FileHash (Join-Path $outputPath "sameboy.js"), (Join-Path $outputPath "sameboy.wasm"), (Join-Path $outputPath "sameboy-runtime.mjs") -Algorithm SHA256
