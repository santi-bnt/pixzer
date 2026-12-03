# Browser player compatibility matrix

This matrix separates configured launch routes from proven gameplay. The player remains experimental; the library uses “Try player” and explicitly says validation is pending. No browser support claim should be inferred from a successful app build.

| Console | EmulatorJS core        | Core assets pinned/self-hosted | Video + game start                                                                 | Audio        | Keyboard/gamepad | Touch        | Save/reopen  | Browser/device evidence                                             |
| ------- | ---------------------- | ------------------------------ | ---------------------------------------------------------------------------------- | ------------ | ---------------- | ------------ | ------------ | ------------------------------------------------------------------- |
| GB      | Gambatte 4.2.3         | Yes; normal and legacy builds  | Not verified in this change                                                        | Not verified | Not verified     | Not verified | Not verified | None for this change                                                |
| GBC     | Gambatte 4.2.3         | Yes; normal and legacy builds  | Not verified in this change                                                        | Not verified | Not verified     | Not verified | Not verified | None for this change                                                |
| GBA     | mGBA 4.2.3             | Yes; normal and legacy builds  | Not verified in this change                                                        | Not verified | Not verified     | Not verified | Not verified | None for this change                                                |
| NDS     | DeSmuME 2015 4.2.3     | Yes; existing assets           | Historical result: Pong DS reached title/language screen and both screens rendered | Not verified | Not verified     | Not verified | Not verified | Chromium 157 / Playwright, 2026-12-01; no playable session evidence |
| N64     | Mupen64Plus-Next 4.2.3 | Yes; normal and legacy builds  | Not verified in this change                                                        | Not verified | Not verified     | Not verified | Not verified | None for this change                                                |

## Shared implementation

- The invited-user server route checks that the game belongs to the current account. Only Google Drive-backed games enter this player route; R2 playback remains unavailable.
- The browser downloads from the existing authenticated pixzer endpoint with same-origin credentials, checks the exact recorded byte count, and stores a byte-verified local copy under the active account's IndexedDB partition.
- The app sends the ROM `Blob` to a different player origin only after download verification. The frame checks `event.source`, exact parent origin, a per-launch nonce, the console/core/control-scheme tuple against its own same-origin registry, and a 256 MiB maximum. It has no Supabase or Google token, and no ROM URL is sent to the player host.
- EmulatorJS receives a console-specific control scheme: `gb` for GB/GBC, `gba`, `nds`, and `n64`. EmulatorJS provides its keyboard, Gamepad API, and virtual-control UI. That integration is configured but its actual control behavior still needs per-console device testing. DS lower-screen input and N64 analog/C controls are not asserted as working until tested.
- Save heads are partitioned by the existing repository's `{ userId, gameId, kind }` key and a versioned slot string containing console, core ID, EmulatorJS/core version, and ROM SHA-256. State and battery saves remain separate. Save state compatibility is deliberately not shared across cores or ROM byte changes. Save persistence is local only; no Drive save-sync path is implemented.
- Player dependencies load only from the configured separate player origin. CSP permits exact app origins and same-origin/blob resources only. Do not add a wildcard origin or expose the app Preview to make an iframe work.

## Required Vercel setup

Create a separate static Vercel project from this repository with root directory `player-origin`, Framework Preset `Other`, and output directory `public`. Keep its deployment isolated from pixzer Auth/API data. Set the app variable `PIXZER_EMULATOR_PLAYER_ORIGIN` only in Preview to the exact dedicated player origin. Add the exact stable Preview app origin to `player-origin/vercel.json` `frame-ancestors`; the current checkout cannot infer that deployment URL, so do not guess it. Production currently lists only `https://pixzer.vercel.app` plus local development origins. Keep Vercel Authentication enabled for pixzer Preview. The static player host may need to be publicly fetchable for an iframe, but it contains only reviewed public code/assets; it must never contain ROMs or credentials.

## Unresolved release gates

1. Real, redistributable homebrew fixtures and browser tests for each system: start/gameplay, video, audible output, controls, save/load, interrupted/failed download, and teardown. Keep test images outside the app/player output and Git.
2. Test each supported desktop browser and a real iPhone Safari tab + installed PWA separately. Do not claim iPhone support from desktop viewport emulation. iOS may restrict Gamepad API, interactive fullscreen, autoplay/audio, and memory; detect behavior and show a fallback.
3. Run an actual authenticated Google Drive download through pixzer for every console, then compare the checksum observed before core start.
4. Resolve license compatibility and complete corresponding-source/build provenance for the exact EmulatorJS/core binaries before public redistribution. See `player-origin/ASSET-PROVENANCE.md`; GPLv2 and GPLv3 components plus mGBA's MPL notice require a qualified review.
5. Provide verified exact static-player deployment URL and preview parent origin. No wildcard `frame-ancestors`, auth bypass, or production activation.
