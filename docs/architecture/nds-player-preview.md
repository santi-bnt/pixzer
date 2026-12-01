# Nintendo DS player preview

## Implementation boundary

- `/play/[id]` is server-protected by the existing invited-user check and verifies that the selected NDS game belongs to that user and uses Google Drive.
- The browser downloads through pixzer's authenticated Drive route, checks the exact recorded length, and verifies the response SHA-256 before the emulator starts. The same bytes are cached only in the current account's IndexedDB partition.
- The player frame must be hosted on a **different origin** from the pixzer app. The frame uses `sandbox="allow-scripts allow-same-origin …"` because EmulatorJS reads `localStorage` at startup. This remains isolated from the app only while the frame is cross-origin. The app rejects a missing or same-origin player URL; do not remove that check or host the frame on the app origin.
- The isolated player CSP currently permits `unsafe-eval` and `blob:` script execution because the tested DeSmuME 2015 runtime dynamically compiles/loads its core. That is a material trust boundary: runtime code from the pinned EmulatorJS CDN executes with access to the ROM in the player frame. The app does not explicitly upload ROM bytes to the CDN, but CDN code is not cryptographically pinned/self-hosted here. Treat this as preview-only until reviewed, self-hosted runtime assets and a narrower CSP are in place.
- Parent/frame messages are limited by `event.source`, exact origins, a per-launch nonce, and a schema allowlist. ROM and user-supplied firmware bytes are transferred as in-memory `Blob`s. They are not put in URLs or sent to the EmulatorJS CDN.
- Saves are account/game/core/checksum scoped in local IndexedDB and use the existing immutable version/outbox interface. Drive save sync is not implemented. A save is not durable until local IndexedDB confirms its write.
- Browser-side memory use includes the ROM Blob and the core's WebAssembly allocation. The current hard ceiling is 256 MiB; this does not guarantee that a mobile device can load a file near that ceiling.

## Required environment

`PIXZER_EMULATOR_PLAYER_ORIGIN` is the absolute origin serving the same reviewed player document, on a host distinct from the pixzer app. Example local topology: app `http://localhost:3000`, player `http://localhost:3001`. Production requires a separately hosted player origin and a corresponding `PIXZER_EMULATOR_ALLOWED_PARENT_ORIGINS` value. Do not point the player to `pixzer.vercel.app` itself. The player-origin deployment is not configured by this code change.

`PIXZER_EMULATOR_ALLOWED_PARENT_ORIGINS` is a space/comma-separated allowlist used to build the player's `frame-ancestors` CSP. Use exact origins only. Localhost HTTP is accepted only for local development; hosted origins must use HTTPS. Build/deploy the player with only the intended pixzer app origin in this list.

The player fetches pinned EmulatorJS 4.2.3 runtime assets from `https://cdn.emulatorjs.org/4.2.3/data/`. This means playback requires network access to that CDN and makes the CDN a runtime availability/privacy dependency. Although pixzer passes ROM bytes through a local Blob and does not make a ROM upload request to the CDN, CDN-supplied code runs in the frame and could read those bytes. The code does not vendor or hash the complete runtime assets. A production release must self-host reviewed assets and complete exact-version license/source/notice review; the current CDN dependency is preview-only.

## Core and license comparison

| Core | Preview decision | BIOS / firmware | License note |
| --- | --- | --- | --- |
| DeSmuME 2015 | Selected first because the real Pong DS startup test ran with it and no user firmware. | No additional BIOS was selected for the observed startup test. | Libretro documentation identifies the core as GPLv2; review the exact distributed EmulatorJS build and corresponding notices/source before shipping. |
| DeSmuME | Not tested. | Requirements and behavior depend on the packaged build; do not infer compatibility from another core. | Upstream DeSmuME is GPL-2.0; exact packaged release review remains required. |
| melonDS | Optional code path only; not tested. | Requires user-provided `bios7.bin`, `bios9.bin`, and `firmware.bin`; pixzer does not provide these. Selected files are memory-only. | Review the exact EmulatorJS core and upstream melonDS license before distribution; no firmware is included. |

References: [EmulatorJS DS core docs](https://emulatorjs.org/docs/systems/nintendo-ds/), [EmulatorJS embedding guide](https://emulatorjs.org/docs/embed/), [EmulatorJS GPL-3.0](https://github.com/EmulatorJS/EmulatorJS/blob/main/LICENSE), [DeSmuME 2015 Libretro docs](https://docs.libretro.com/library/desmume_2015/), [DeSmuME source](https://github.com/TASEmulators/desmume), [melonDS GPL-3.0 license](https://github.com/melonDS-emu/melonDS/blob/master/LICENSE), [Pong DS official page and GPLv3 notice](https://pongds.aldatsa.eus/).

## Recorded browser check

On 2026-12-01, Chromium 157 / Playwright loaded the official Pong DS v1.1.0 test image (403,520 bytes; SHA-256 `102f3c58182aa1b9273b2825d67ad6e575a6223e2504b5ffc5370e117b764cd9`) from a local temporary server into EmulatorJS 4.2.3 / DeSmuME 2015. The separated-origin sandbox emitted its game-start signal, and the browser rendered the Pong DS title/language screen with both DS displays. This confirms the core starts and the dual-screen composition renders, but not a playable match. It did **not** confirm audio, keyboard/gamepad/touch controls, save restore, authenticated pixzer downloads, local Supabase Auth, iPhone Safari, or a Vercel Preview. An earlier sandbox run exposed that EmulatorJS reads `localStorage` and fails in an opaque origin; the corrected, cross-origin frame was re-tested and that specific startup blocker is cleared.

The test image and screenshots are temporary local artifacts outside Git. No ROM, BIOS, or firmware is included in the repository.
