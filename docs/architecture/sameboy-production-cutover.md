# SameBoy production cutover

Status: the static origin is prepared and public; SameBoy is not enabled in the pixzer app.

## Prepared player origin

- Project: `pixzer-sameboy-player-prod` (separate from `pixzer`, `pixzer-player-origin`, and `pixzer-player-origin-preview`).
- Stable origin: `https://pixzer-sameboy-player-prod.vercel.app`.
- Deployment: `dpl_5ZQVxi6xRys2jBMnxQgLebDjsyBB`.
- The production package copies the nine approved public files byte-for-byte from `player-sameboy-preview/public/`. Its verifier confirms the pinned byte counts and SHA-256 hashes, and rejects extra files, ROMs, firmware, and other emulator cores.
- The project contains only static files and license notices; it has no APIs, credentials, ROMs, saves, or user information. Vercel Authentication is disabled only on this static project so the iframe can load publicly. The pixzer app and Preview protections were not changed.
- The current standalone player project `pixzer-player-origin` is a separate unconnected project whose stable alias still points to the Dec 27 one-off deployment. Its deployed SameBoy files differ because that deployment predates and does not track the approved isolated package. It was left untouched.

The deployed production player returns HTTP 200 without redirects or authentication for HTML, frame module, runtime module, JavaScript, and WASM. All nine deployed static files match the approved SHA-256 values. Its effective CSP is:

```text
frame-ancestors 'self' https://pixzer.vercel.app
```

No wildcard or Vercel deployment origin is authorized.

## App CSP and activation

The app's production `frame-src` policy includes this one exact origin. Preview continues to admit only its existing explicitly configured player origins. The app chooses the SameBoy origin only when both conditions are set on the pixzer Production deployment:

```text
PIXZER_SAMEBOY_PLAYER_ORIGIN=https://pixzer-sameboy-player-prod.vercel.app
PIXZER_GB_ENGINE=sameboy-direct
```

Neither variable was added to the Production app. Until explicit activation, GB/GBC retain their current app engine behavior. GBA, NDS, and N64 continue to use `PIXZER_EMULATOR_PLAYER_ORIGIN`. Drive, Supabase, OAuth, and all other environment variables are outside this cutover.

## Verified behavior

- Preview GB and GBC were physically validated on iPhone. Safari iOS may require the existing Retry sound control.
- The direct SameBoy integration E2E passes with the local SameBoy origin. GBA, NDS, and N64 resolve to the existing multi-console origin in the focused routing unit test.
- `npm run lint`, `npm run typecheck`, `npm run build`, the 16 focused emulator unit tests, and the production bundle verifier pass.

## Rollback

No app cutover has occurred. The new static project is inert until the pixzer app selects it, so leaving its public files deployed cannot change gameplay or private data access. If a later app activation fails:

1. Roll back the pixzer app deployment to the recorded pre-cutover deployment.
2. Remove only `PIXZER_GB_ENGINE` and `PIXZER_SAMEBOY_PLAYER_ORIGIN` from the pixzer Production project, then redeploy the app if needed. Leave `PIXZER_EMULATOR_PLAYER_ORIGIN`, Drive/Supabase/OAuth settings, the Preview project, and the existing player origin unchanged.
3. Confirm GBA, NDS, and N64 still use the previous multi-console player origin.

The standalone SameBoy project can remain deployed while the app is rolled back; its static files contain no private data and the app no longer selects that origin. The existing player origin was never changed.
