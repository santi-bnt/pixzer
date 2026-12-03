# Emulator asset provenance

Reviewed and pinned for the Nintendo DS preview, 2026-12-01. Only the DeSmuME 2015 core is exposed.

| Asset | Source/version | License | SHA-256 / size |
| --- | --- | --- | --- |
| EmulatorJS runtime source and data files | `@emulatorjs/emulatorjs@4.2.3`, npm `gitHead` `e150dc0491ae747028919fb82d6598954976ede6` | GPL-3.0; full text in `public/licenses/EmulatorJS-GPL-3.0.txt` | npm archive SHA-256 `8033A18A3398CAE5EFD7A4C12A633B10672435977290959633D671365B589639`, 548,792 bytes |
| DeSmuME 2015 browser core data, WebGL2 | `@emulatorjs/core-desmume2015@4.2.3` | GPL-2.0 per Libretro docs; full text in `public/licenses/DeSmuME-2015-GPL-2.0.txt` | npm archive SHA-256 `6C0045F52AEC2A1DD002E1601416007B146D45B35F24D50C07C27ECD2B020955`, 4,295,031 bytes; extracted file SHA-256 `6F45DA7F37007C0A69B7D91490B43E8294D4D642D1CC4AC999B341416F1CE13F`, 1,043,573 bytes |
| DeSmuME 2015 browser core data, legacy WebGL | same package as above | GPL-2.0 | extracted file SHA-256 `BA82A44D33C8916F001F023DE42FF1F6D5324A62CD767919F40843D1D007BB58`, 1,042,695 bytes |
| DeSmuME 2015 source snapshot | [EmulatorJS/desmume2015](https://github.com/EmulatorJS/desmume2015), commit `b4ae0af744cf8f7895f3586ece449f876f3142e6`; retained in `third_party/desmume2015/desmume` | GPL-2.0 | source archive SHA-256 `03CD260153541E78D25A107972EC179A66B225D0E9539A503107F957D0BA91E6`, 1,366,559 bytes |

The npm metadata currently reports no SPDX license for the core package and its gitHead points to the EmulatorJS monorepo release, while the upstream Libretro documentation identifies the core as GPLv2. The package report records its build date but does not identify a source commit or reproducible build environment. The source snapshot is included for compliance review, but it cannot prove that the published core archive was built from that exact tree.

The project license relationship between the GPLv3 EmulatorJS frontend and GPLv2 DeSmuME 2015 core needs legal review before any public production distribution. Self-hosting removes runtime code delivery from the EmulatorJS CDN; it does not resolve the licensing compatibility or core build-provenance questions.

The EmulatorJS update-check request and remote core fallback were removed from the vendored source. The player CSP allows scripts, data, workers, and connections only from its own origin or `blob:` URLs. Keep this policy in place and verify the browser network log after asset upgrades.

No ROM, BIOS dump, firmware dump, proprietary save, or user library file is included.
