# pixzer pause handoff

Status checked 2027-01-02. No Production variables, deployments, database rows, Drive files, or protections were changed during this check.

## Production evidence and limits

- The `main` commit `d4a76f4940523b19fc31ca0c39bd886eea8b2709` has a successful Vercel check. `https://pixzer.vercel.app/` returns HTTP 200. `/library` and `/play/*` redirect unauthenticated requests to `/login`; the Drive status and game download APIs return 401 without a session.
- Supabase Production `pxxtzjpjtigikolauxwc` is `ACTIVE_HEALTHY`. Its migration history has the eight core/storage migrations through the production keepalive probe; it does not include Google Picker. Supabase Test `zkgvbxcanjuqbnvrnnmc` is `ACTIVE_HEALTHY` and has the Picker migration.
- `https://pixzer-sameboy-player-prod.vercel.app` serves all nine approved static SameBoy files with HTTP 200. Each served file's SHA-256 matches `player-sameboy-production/public/`. The player CSP allows `frame-ancestors 'self' https://pixzer.vercel.app`.
- This confirms the static Production player bundle and route protection, not an authenticated game session. The source selects SameBoy only when `PIXZER_GB_ENGINE=sameboy-direct` and `PIXZER_SAMEBOY_PLAYER_ORIGIN=https://pixzer-sameboy-player-prod.vercel.app`. Effective Production variables could not be inspected because no authenticated Vercel CLI/project access is available in this workspace. Therefore GB/GBC gameplay, real Google Drive connection, My Library data, authenticated download, and cloud save restore are **not confirmed in Production** by this check. Do not infer runtime activation from the player's HTTP 200 or the Vercel check alone.

## Google Picker PR

- PR #16 remains isolated on `codex/google-drive-picker-import-20270101`, head `98a1a0ee86196a48cc62ce9879d104a1c2ca5efc`; it has not been merged.
- GitHub CI and Isolated database tests pass. The database job applied all active migrations, passed 8 pgTAP suites/248 assertions, and passed quota, Drive lease, and rate-limit concurrency checks.
- Vercel passes as an explicitly labelled PR candidate build only. It is not authenticated Preview readiness.
- Emulator browser E2E still fails the independent GBA audio measurement: the core context/output are running but measured peak is zero. The same run passed the GB and GBC boot/input/save-state cases. A rerun request was denied by GitHub with HTTP 403.
- Picker's authenticated Google selection/import into the stable Preview, followed by authenticated download and save restore, has not been demonstrated. Keep the PR unmerged and do not publish Picker to Production until that Preview flow is validated and the user approves the release.

## Rollback

- SameBoy: if Production is selecting the new origin and a regression occurs, follow [`sameboy-production-cutover.md`](../architecture/sameboy-production-cutover.md): remove only `PIXZER_GB_ENGINE` and `PIXZER_SAMEBOY_PLAYER_ORIGIN` from the pixzer Production project and redeploy the last known-good app deployment. Keep `PIXZER_EMULATOR_PLAYER_ORIGIN`, Drive, Supabase, OAuth, RLS, Vercel protections, and the static player project unchanged. Confirm GB/GBC routing after rollback.
- Picker: no Production schema or configuration changed. Keep PR #16 unmerged while blocked. If a future stable-Preview integration fails, revert that integration on the stable branch; do not roll back or rotate Production credentials or Drive data.

## Resume checklist

1. With authorized read-only Vercel access, verify the two Production SameBoy variables by name and confirm the deployment SHA/alias. Never copy or print secret values.
2. In a real Production account session, verify Google sign-in, My Library, Drive connection, an existing ROM download, GB and GBC launch, and a save/restore round trip without changing or deleting existing files.
3. Keep Picker in the PR until the stable Preview passes authenticated multi-select import, duplicate handling, download, and library removal without deleting the original Drive file. Then request explicit approval before any Production cutover.
4. Leave the GBA audio E2E failure for a later, separately authorized emulator task; no GBA, NDS, or N64 development is part of this pause.

The Preview process and contributor gate remain in [`PREVIEW-RUNBOOK.md`](PREVIEW-RUNBOOK.md) and [`AGENTS.md`](../../AGENTS.md).
