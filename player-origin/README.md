# pixzer isolated browser player origin

This source tree contains the direct SameBoy runtime for GB/GBC and the pinned EmulatorJS 4.2.3 runtime for the existing GB/GBC/GBA/NDS/N64 path. The stable Vercel alias currently serves a SameBoy-only bundle: `/sameboy-frame.html` is available, while `/player-frame.html` returns 404. The application still defaults to EmulatorJS unless `PIXZER_GB_ENGINE=sameboy-direct` is explicitly set; GBA, NDS, and N64 use EmulatorJS. That mismatch prevents the normal production path from launching.

## Local development

Run pixzer at `http://localhost:3000` and `node player-origin/dev-server.mjs` from the repository root. Set `PIXZER_EMULATOR_PLAYER_ORIGIN=http://127.0.0.1:3101` and `PIXZER_GB_ENGINE=sameboy-direct` for the local direct SameBoy path. The dev server binds to loopback and serves the direct SameBoy document with a strict CSP.

The parent app authenticates and verifies a game download before transferring bytes to a sandboxed iframe. The iframe sandbox remains `allow-scripts allow-same-origin allow-pointer-lock allow-downloads`. The parent validates frame `source` and exact origin; the child validates parent `source`, exact origin, launch nonce, console/core mapping, and maximum ROM size. Save bytes return through the same nonce-bound channel. The player receives no Supabase or Google credentials and no ROM URL.

## Reproducible SameBoy package

Source commit, fixed Emscripten image and apt snapshot, RGBDS source, build recipe, hashes, and license notices are documented in [`sameboy-build/DISTRIBUTION.md`](sameboy-build/DISTRIBUTION.md) and [`ASSET-PROVENANCE.md`](ASSET-PROVENANCE.md). Final link optimization is `-O2`; the earlier `-O3` build accepted input but produced a blank framebuffer and is rejected.

Generate the isolated package with:

```powershell
./scripts/package-sameboy-player.ps1 -OutputDirectory 'artifacts/sameboy-build/sameboy-prod-preview-review-final'
```

It validates the committed runtime hashes, excludes ROMs, firmware, EmulatorJS, Gambatte, and other cores, and uses the exact Production/authorized-Preview allowlist from `player-origin/allowed-parent-origins.json`. Wildcard parent origins are rejected. Choose a new output directory; the script refuses to overwrite an existing artifact.

For a local review of restoring the existing EmulatorJS route, run:

```powershell
node scripts/package-player-origin-review.mjs
```

That package contains both frame documents, the exact four configured EmulatorJS cores, and SameBoy, with a generated integrity manifest and exact Production/authorized-Preview `frame-ancestors`. It is written only under ignored `artifacts/` and retains `review-only-stop-ship-not-cleared`. Do not deploy it: [asset provenance](ASSET-PROVENANCE.md) still records unresolved distribution-source and license obligations for EmulatorJS and several cores.

## Current Vercel state

Read-only checks on 2026-12-28 found:

- `https://pixzer-player-origin.vercel.app/sameboy-frame.html` returns `200` without an authentication challenge.
- `https://pixzer-player-origin.vercel.app/player-frame.html` returns `404`.
- The live SameBoy document's `frame-ancestors` allows only the exact branch Preview `https://pixzer-git-codex-browser-emulator-20261129-santi-bnts-projects.vercel.app`; it does not allow `https://pixzer.vercel.app`.
- The live JS and WASM match the final reproducible bundle byte-for-byte. The live runtime adapter is 7,003 bytes and also matches the normalized final file; an earlier Windows package had 165 CRLF bytes and a different size/hash despite identical lines. All nine expected SameBoy frame, runtime and license paths return `200`; the EmulatorJS frame remains `404`.
- The source configuration in this PR declares separate policies for `/player-frame.html` and `/sameboy-frame.html`, allowing only Production `https://pixzer.vercel.app` and that exact Preview.
- The pixzer app's `/play/:path*` CSP admits only `https://pixzer-player-origin.vercel.app` outside development. Local loopback is allowed only in development.

No Vercel environment, deployment, or authentication setting was changed. To restore production after this PR is reviewed and the distribution stop-ship is resolved, set `PIXZER_EMULATOR_PLAYER_ORIGIN=https://pixzer-player-origin.vercel.app` in the pixzer Vercel project's **Production** environment and redeploy that project. Leave `PIXZER_GB_ENGINE` unset to retain EmulatorJS as the GB/GBC default. Do not change Preview variables in this repair.

## Validation limits

The local review bundle passes asset-integrity checks and contains no ROM, BIOS, firmware, save, credential, or unapproved core file. Local Chromium integrated E2E runs the existing redistributable fixtures through the isolated iframe and checks real framebuffer transitions, input, save/reload, and GBA audio samples. This does not prove authenticated My Library/Drive operation, physical-speaker audibility, Vercel iframe behavior after redeployment, or physical iPhone Safari compatibility. The public distribution stop-ship remains active.
