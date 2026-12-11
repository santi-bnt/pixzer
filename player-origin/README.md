# pixzer isolated browser player origin

This folder is the root of a separate, static Vercel project. It contains only public emulator assets and a sandboxed frame; it must not contain ROMs, BIOS, firmware, saves, user tokens, or Supabase credentials. The core registry maps GB/GBC to Gambatte, GBA to mGBA, NDS to DeSmuME 2015, and N64 to Mupen64Plus-Next. These five routes are experimental until each system passes the recorded real-browser test matrix.

## Local development

Run the app at `http://localhost:3000`, then run `node player-origin/dev-server.mjs` from the repository root. Set `PIXZER_EMULATOR_PLAYER_ORIGIN=http://localhost:3001` in the app's local environment. The local player binds only to `127.0.0.1` and allows the two loopback app origins by default. For a harness on a different local port, set `PIXZER_EMULATOR_ALLOWED_PARENT_ORIGINS` to the exact app and harness origins before starting the player server.

## Vercel project

Create a second Vercel project from this repository, set **Root Directory** to `player-origin`, **Framework Preset** to **Other**, and **Output Directory** to `public`. Assign a dedicated player domain, then set `PIXZER_EMULATOR_PLAYER_ORIGIN` only in the pixzer Preview environment until the player has passed review.

The player is a static delivery origin with no private data, Auth session, API, ROMs, or secrets. Vercel Authentication on this origin may block iframe loading; keep the pixzer app Preview protected, and only make the dedicated static asset origin public if required for the frame to load. Its CSP still restricts which app origins may embed it. Do not weaken protection on the pixzer app or expose its Preview data.

The `frame-ancestors` list in `vercel.json` is deliberately exact. Add the exact authorized pixzer Preview origin after Vercel reveals its stable branch URL. Do not use a `*.vercel.app` wildcard. Keep `https://pixzer.vercel.app` as the only production app origin. Do not add an origin that is not controlled by pixzer.

The static origin executes only local scripts, uses a restrictive CSP, and has no access to pixzer's cookies because it is a different origin. The parent sends a game Blob only after the server's authenticated Google Drive route has verified ownership, size, and provider checksum. The player returns save bytes to the authenticated parent through a nonce-bound, origin-checked message channel; saves remain local to the account/device partition.

## Preview readiness and access control (2026-12-11)

The pixzer app Preview for the player branch reports a successful Vercel check, but this checkout is not linked to a Vercel project and has no Vercel CLI available, so the exact deployment URL, project settings, protection state, and Preview variables could not be inspected here. The separate `player-origin` Vercel project is not verified as deployed. Keep the app Preview behind Vercel Authentication; do not add a protection bypass or alter Production variables.

When an authorized Vercel operator configures the separate static project, use these exact project fields:

- **Git repository:** `santi-bnt/pixzer`
- **Root Directory:** `player-origin`
- **Framework Preset:** `Other`
- **Output Directory:** `public` (already set in `vercel.json`)
- **Build/Install Command:** leave unset; this folder is a static asset site with no package install or build step.
- **Environment Variables:** none in the static player project.
- **Preview protection:** keep Vercel Authentication enabled. Do not bypass it to make the iframe load; verify the protected cross-origin iframe flow with an authorized browser session first.

In the pixzer app project's **Preview** environment only, `PIXZER_EMULATOR_PLAYER_ORIGIN` must equal the final HTTPS origin assigned to that static project, with no path or trailing slash. In `player-origin/vercel.json`, `frame-ancestors` must contain only the exact app origins authorized to embed it: keep `https://pixzer.vercel.app` and loopback development origins as appropriate, and add the exact stable pixzer Preview origin only after Vercel assigns and verifies it. Never use a `*.vercel.app` wildcard. The current CSP has no app Preview origin, so the deployed frame must not be treated as Preview-ready yet.

The app's Vercel check is not an authenticated Drive test. On 2026-12-11, the authorized Supabase test project was returned as inactive by the read-only project check, while the local Docker engine was unavailable. No Auth session, Drive connection, private ROM, or save was accessed. Do not substitute the production Supabase project. Resume an approved test database or start the existing isolated local stack before testing `/library` → authenticated download/integrity check → gameplay → local save → close/reopen/restore. The 134.2 MB ROM has not been streamed in this branch; small emulator fixtures do not establish its performance.

Do not make the static core origin public until the license and corresponding-source/build-provenance gates in [`ASSET-PROVENANCE.md`](./ASSET-PROVENANCE.md) are resolved. Vercel Preview deployment success does not clear these distribution obligations.

## Asset provenance and license review

The browser runtime is EmulatorJS 4.2.3 (`@emulatorjs/emulatorjs` npm package) with self-hosted cores at the same version. `public/data/src` is the readable upstream runtime source; the runtime's update check and external core fallback have been removed. Core archives and reports are local. Exact package integrity, extracted-file SHA-256 values and source references are in `ASSET-PROVENANCE.md`.

The EmulatorJS package is GPL-3.0. Core license texts and upstream sources are documented in `public/licenses/` and `ASSET-PROVENANCE.md`. Upstream source/build provenance is not exact for the additional core archives, and GPL/MPL compatibility questions remain. Obtain legal review and corresponding-source/build provenance before public distribution. This branch is not a production-ready emulator distribution.

No copyrighted ROM, BIOS dump, firmware dump, user save, or proprietary image is included. No BIOS/firmware is needed or bundled by pixzer. For DS, the registered DeSmuME 2015 core remains the tested-startup choice; other cores are not exposed.
