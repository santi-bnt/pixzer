# SameBoy direct player distribution

This package is the Game Boy and Game Boy Color player only. It does not contain EmulatorJS, Gambatte, another core, a game ROM, a save, a BIOS, a firmware dump, a user credential, or a Supabase/Drive secret.

## Source and build

- SameBoy upstream: `LIJI32/SameBoy`, release tag `v1.0.3`, source commit `208ba4afabffab9edde416f2dbb8ae459e34adb8`.
- Pinned builder image: `emscripten/emsdk@sha256:8847dad4171ebc8a53d9ae5cda86a2546ef5b2e68834c14dc1ba2b2962e125cc` (Emscripten 3.1.64, LLVM `a1fe3902bf73a3802eae0357d273d0e37ea79898`). Ubuntu packages resolve from the dated Jammy snapshot `20261227T000000Z`.
- RGBDS build dependency: commit `556c8a968aebfa5ed20589b514690a5e26e7c0d0`.
- Build recipe: `scripts/build-sameboy-wasm.ps1`, Dockerfile and `pixzer-libretro-bridge.c` in `player-origin/sameboy-build/`.
- Audio build adjustment: the pinned libretro frontend's default `GB clock / 2` rate is about 2.097 MHz, beyond browser buffer rates and the bridge limit. The build recipe pins SameBoy's own APU resampler to 48 kHz before compiling; the bridge now reports the actual rate and receives about 804 stereo frames per Game Boy frame instead of filling its 8,192-frame cap.
- Final link uses `emcc -O2`. An `-O3` link was rejected because Chromium showed a white framebuffer despite accepting inputs. The O2 artifact passed the direct and integrated GB/GBC fixture tests in Chromium and WebKit.
- Reproducibility note: two fresh clean O2 builds, `repro-main-c03-lf1` and `repro-main-c03-lf2`, produced byte-identical JavaScript, WASM, and runtime adapter. Both generated text files use LF; the packaged files match those exact hashes. Both the Emscripten image digest and apt snapshot timestamp are fixed.
- SameBoy boot firmware is generated from the pinned SameBoy assembly sources. No commercial firmware or user ROM is used in the published bundle.

## Bundle integrity

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| `sameboy-frame.css` | 2,105 | `5B74E97297D7715D67847F87878A4F229984375D7EE0E982BD23EAE3485B954F` |
| `sameboy-frame.html` | 880 | `A7928361A410DD1081842CE0AF9AEF92F7E773A2E1B2C2ECB92DF5FA616F5FE1` |
| `sameboy-frame.mjs` | 20,362 | `DFA80CC5475ECFD0E7EAA4BB2472E93AB573BFBA05BE88D06743FF453D5F8023` |
| `licenses/Emscripten-LICENSE.txt` | 5,091 | `2FD38DC06E484CDD7A3F1E2F6577F5D53062052A2FD85131B56B89FBD673731C` |
| `licenses/libretro-API-MIT.txt` | 1,067 | `76232B428BF62BE79E63AAD10115DA3628B04E689F49E4FDE81FCF748D414F65` |
| `licenses/SameBoy-MIT.txt` | 1,490 | `31605270C082B208BFE4E5AACDB4AE1179A9CE861D96F685ECF4606B0ADE83B6` |
| `sameboy/sameboy-runtime.mjs` | 10,329 | `00465E21AD78C10430B22A7A95827E50DF162CB6ED81C0A58021B65AAB4E06BF` |
| `sameboy/sameboy.js` | 63,877 | `E5A681836379E38277D341B882DEE36E4B00001E388EC9EFA8246D067695DDC3` |
| `sameboy/sameboy.wasm` | 233,984 | `16FD5338BC802B1428B0DD6BCED536EBB3291E0B67B0A3669221F4C671A9D27B` |

These exact nine public files are the complete static SameBoy bundle. The packaging verifier rejects missing or extra paths and checks every byte count and SHA-256. Text files are pinned to LF in `.gitattributes`; WASM stays binary.

## Licenses and notices

- SameBoy core/source: Expat/MIT, with the upstream notice in `licenses/SameBoy-MIT.txt`. This does not cover the separately licensed `iOS` and `HexFiend` source directories; neither is linked into the WebAssembly core.
- SameBoy's bundled `libretro/libretro.h`: its Expat notice is in `licenses/libretro-API-MIT.txt`.
- Emscripten generated JavaScript/runtime code: MIT notice in `licenses/Emscripten-LICENSE.txt`.
- RGBDS is build-time only; its source/binary is not distributed in the player asset bundle. The core uses SameBoy-authored boot ROM assembly compiled by RGBDS.
- The 2048 and GBHack ROMs used for tests remain local test fixtures and are not in this package.

## Security and scope

The parent app downloads and verifies private ROM bytes, then transfers them to this origin using a nonce-bound `postMessage` to a sandboxed iframe. This origin does not download, store, or expose ROMs or saves. The reviewed parent allowlist contains only the exact Production and authorized Preview HTTPS origins in `player-origin/allowed-parent-origins.json`; wildcard Vercel origins are rejected. The player document uses only same-origin scripts plus `wasm-unsafe-eval` for WebAssembly. `unsafe-inline` is allowed for styles only because WebKit rejected its CSS during the strict-style E2E; executable inline scripts and general `unsafe-eval` remain prohibited. The app parent CSP separately admits only this origin. Vercel deployment protection on the pixzer app must remain enabled.

This package is a review candidate. It is not evidence of authenticated My Library/Google Drive operation or physical iPhone Safari compatibility. Do not switch the app default engine until those checks pass.
