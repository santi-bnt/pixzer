# pixzer isolated browser player origin

The active review package is the direct SameBoy WebAssembly runtime for Game Boy and Game Boy Color. It does not load EmulatorJS, Gambatte, other console cores, game ROMs, BIOS, firmware, saves, Auth data, or credentials. The legacy EmulatorJS assets elsewhere in this source tree are not part of the deployed SameBoy package.

## Local development

Run pixzer at `http://localhost:3000` and `node player-origin/dev-server.mjs` from the repository root. Set `PIXZER_EMULATOR_PLAYER_ORIGIN=http://127.0.0.1:3001` and `PIXZER_GB_ENGINE=sameboy-direct` for the local app. The dev server binds to loopback and serves the direct SameBoy document with a stricter CSP than the legacy EmulatorJS frame.

The parent app authenticates and verifies a game download before transferring the bytes to a sandboxed iframe. The frame checks the exact parent origin, source window, launch nonce, console/core mapping, and maximum ROM size. Save bytes return through the same nonce-bound channel. The player receives no Supabase or Google credentials and no ROM URL.

## Reproducible SameBoy package

Source commit, fixed Emscripten image and apt snapshot, RGBDS source, build recipe, hashes, and license notices are documented in [`sameboy-build/DISTRIBUTION.md`](sameboy-build/DISTRIBUTION.md) and [`ASSET-PROVENANCE.md`](ASSET-PROVENANCE.md). Final link optimization is `-O2`; the earlier `-O3` build accepted input but produced a blank framebuffer and is rejected.

Generate the isolated static package with:

```powershell
./scripts/package-sameboy-player.ps1 -AllowedParentOrigin 'https://<exact-preview-origin>'
```

The script writes `artifacts/sameboy-build/deploy`, validates the three pinned runtime hashes, and excludes ROMs, firmware, EmulatorJS, Gambatte, and all other cores. It writes an exact `frame-ancestors` allow-list; wildcards are rejected. Do not deploy the full `player-origin` source directory as the SameBoy package.

## Vercel and current Preview

The separate project `pixzer-player-origin` serves the generated static package at `https://pixzer-player-origin.vercel.app`; Vercel Authentication protection remains enabled. Its current package CSP allows only the stable pixzer branch Preview origin `https://pixzer-git-codex-browser-emulator-20261129-santi-bnts-projects.vercel.app` to frame the player. The exact host is not a wildcard.

Only that pixzer Preview branch has `PIXZER_EMULATOR_PLAYER_ORIGIN=https://pixzer-player-origin.vercel.app` and `PIXZER_GB_ENGINE=sameboy-direct`. Its resolved Supabase URL was checked against test project `zkgvbxcanjuqbnvrnnmc`. `PIXZER_GOOGLE_DRIVE_ENABLED` remains false and uploads remain disabled until the existing Drive OAuth client is verified as belonging to the test project. Production pixzer and Supabase variables were not changed.

## Validation limits

The local direct-runtime E2E verifies the pinned Game Boy 2048 fixture, polled core inputs, framebuffer changes, save-state and battery round trips, and audio sample delivery. Integrated GB and GBC tests pass in Chromium and WebKit; they verify the iframe boundary and keep the existing four skins/controls without replacing the iframe. This does not prove authenticated My Library/Drive operation, audible output from a physical speaker, or compatibility on a physical iPhone Safari/PWA. Keep the app Preview protected and test it in a real authenticated browser before claiming those results.
