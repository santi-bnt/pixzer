# pixzer isolated Nintendo DS player origin

This folder is the root of a separate, static Vercel project. It contains only public emulator assets and a sandboxed frame; it must not contain ROMs, BIOS, firmware, saves, user tokens, or Supabase credentials.

## Local development

Run the app at `http://localhost:3000`, then run `node player-origin/dev-server.mjs` from the repository root. Set `PIXZER_EMULATOR_PLAYER_ORIGIN=http://localhost:3001` in the app's local environment. The local player binds only to `127.0.0.1` and allows the two loopback app origins by default. For a harness on a different local port, set `PIXZER_EMULATOR_ALLOWED_PARENT_ORIGINS` to the exact app and harness origins before starting the player server.

## Vercel project

Create a second Vercel project from this repository, set **Root Directory** to `player-origin`, **Framework Preset** to **Other**, and **Output Directory** to `public`. Assign a dedicated player domain, then set `PIXZER_EMULATOR_PLAYER_ORIGIN` only in the pixzer Preview environment until the player has passed review.

The player is a static delivery origin with no private data, Auth session, API, ROMs, or secrets. Vercel Authentication on this origin may block iframe loading; keep the pixzer app Preview protected, and only make the dedicated static asset origin public if required for the frame to load. Its CSP still restricts which app origins may embed it. Do not weaken protection on the pixzer app or expose its Preview data.

The `frame-ancestors` list in `vercel.json` is deliberately exact. Add the exact authorized pixzer Preview origin after Vercel reveals its stable branch URL. Do not use a `*.vercel.app` wildcard. Keep `https://pixzer.vercel.app` as the only production app origin. Do not add an origin that is not controlled by pixzer.

The static origin executes only local scripts, uses a restrictive CSP, and has no access to pixzer's cookies because it is a different origin. The parent sends a game Blob only after the server's authenticated Google Drive route has verified ownership, size, and provider checksum. The player returns save bytes to the authenticated parent through a nonce-bound, origin-checked message channel; saves remain local to the account/device partition.

## Asset provenance and license review

The browser runtime is EmulatorJS 4.2.3 (`@emulatorjs/emulatorjs` npm package) with the DeSmuME 2015 core package at the same version. `public/data/src` is the readable upstream runtime source; the runtime's update check and external core fallback have been removed. Core archives and report are local. Exact downloaded archive SHA-256 values and source references are in `ASSET-PROVENANCE.md`.

The EmulatorJS package is GPL-3.0. The DeSmuME 2015 core is GPL-2.0 according to Libretro's documentation. The DeSmuME source snapshot is included in `third_party/desmume2015/`. The source tree and core artifact are pinned, but the upstream package does not publish a reproducible binary build manifest tying the `.data` artifact to a commit. In addition, the GPLv3/GPLv2 distribution relationship requires legal review before public production release. This branch is not a production-ready emulator distribution.

No copyrighted ROM, BIOS dump, firmware dump, user save, or proprietary image is included. melonDS is not bundled in this isolated preview; only DeSmuME 2015 is exposed in the UI.
