# pixzer Preview runbook

This runbook is the required deployment path for Preview work. It reuses the existing isolated Vercel project, Supabase Test project, Google Drive Test client, and SameBoy Preview player. It does not create resources or change Production.

## Cause of the current Picker Preview failure

The Picker feature deployment was opened on a per-deployment URL while its Preview `NEXT_PUBLIC_SITE_URL` belonged to a different branch. The OAuth origin check only knew `NEXT_PUBLIC_SITE_URL` and `VERCEL_URL`; it did not know Vercel's stable `VERCEL_BRANCH_URL`. That made the callback origin depend on which Preview URL was opened, and the Test redirect allow-list was already anchored to the existing SameBoy integration alias. The feature branch also did not inherit that branch's named Supabase Test server key, which allowed the old resolver to fall through to the generic Preview key for privileged operations.

The fix uses `VERCEL_BRANCH_URL` as the sole canonical Preview origin, redirects deployment URLs to that branch alias before cookies are issued, and makes every `VERCEL_ENV=preview` deployment select only the named Test variables. The full preflight blocks stable-branch deployments with missing or mixed environment values. A Vercel deployment created for a pull request from a feature branch is explicitly a candidate build only: the build logs this status and does not claim OAuth, Drive, Picker, Supabase, or player readiness. Those external checks run on the stable integration branch after the PR is integrated. A non-PR Preview deployment from an unconfigured branch still fails closed.

## Stable integration Preview

Use the long-lived branch `codex/sameboy-preview-isolated-20261228` as the integration branch for authenticated Previews. Do not use a feature branch's one-deployment URL for Google Login, Drive, or Picker testing.

- Vercel project: `pixzer` in `santi-bnts-projects`.
- Vercel Production branch stays `main`.
- Stable Preview branch alias: <https://pixzer-git-codex-sameboy-preview-iso-d03ce3-santi-bnts-projects.vercel.app>.
- Supabase Test: project `zkgvbxcanjuqbnvrnnmc`, URL `https://zkgvbxcanjuqbnvrnnmc.supabase.co`.
- SameBoy Preview player: `https://pixzer-player-origin-preview.vercel.app`.
- Vercel Deployment Protection remains enabled. The proxy canonicalizes Preview requests to `VERCEL_BRANCH_URL` before session cookies or OAuth flows are created; it does not bypass protection.

Vercel must expose its system environment variables to the deployment. The application uses `VERCEL_BRANCH_URL` as the sole canonical Preview origin. A generated deployment URL in `VERCEL_URL` is temporary and is not an OAuth origin.

## One-time environment setup

Keep app variables scoped to the Vercel **Preview** environment and, for the isolated Supabase values, to branch `codex/sameboy-preview-isolated-20261228`. Keep Production variables and their values unchanged. Never copy Test secrets into the Production scope.

| Variable | Preview value/source |
| --- | --- |
| `NEXT_PUBLIC_SITE_URL` | `https://pixzer-git-codex-sameboy-preview-iso-d03ce3-santi-bnts-projects.vercel.app` |
| `NEXT_PUBLIC_PIXZER_TEST_SUPABASE_URL` | `https://zkgvbxcanjuqbnvrnnmc.supabase.co` |
| `NEXT_PUBLIC_PIXZER_TEST_SUPABASE_PUBLISHABLE_KEY` | Publishable key from Supabase Test `zkgvbxcanjuqbnvrnnmc` |
| `PIXZER_TEST_SUPABASE_SECRET_KEY` | Server-only secret key from Supabase Test; do not print or put in Git |
| `GOOGLE_DRIVE_CLIENT_ID` / `GOOGLE_DRIVE_CLIENT_SECRET` | Existing `pixzer-drive-dev` OAuth client only |
| `GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY` | Existing Test key; preserve it so Test Drive connections remain decryptable |
| `PIXZER_GOOGLE_DRIVE_ENABLED` | `true` |
| `PIXZER_GOOGLE_DRIVE_UPLOADS_ENABLED` | `true` |
| `GOOGLE_PICKER_API_KEY` | Restricted browser API key for the `pixzer-drive-dev` Google Cloud project |
| `GOOGLE_PICKER_APP_ID` | Numeric Google Cloud project number for `pixzer-drive-dev` |
| `PIXZER_EMULATOR_PLAYER_ORIGIN` | `https://pixzer-player-origin-preview.vercel.app` |

Picker's API key and app ID are browser configuration. Keep them in Preview only, restrict the API key to Google Picker API and to this HTTP referrer:

```text
https://pixzer-git-codex-sameboy-preview-iso-d03ce3-santi-bnts-projects.vercel.app/*
```

Do not add `vercel.com`, `vercel.live`, a wildcard hostname, or the Production origin to this key restriction. Keep the API key value and both server-side Drive credentials out of logs and Git.

The Preview resolver always selects the named `NEXT_PUBLIC_PIXZER_TEST_*` public config and `PIXZER_TEST_SUPABASE_SECRET_KEY`. It never falls back to generic Supabase variables in Vercel Preview. Remove any Preview override that points a generic Supabase URL at Production; Production scope is not changed by this procedure.

## OAuth and Google Cloud URLs

Google Login uses Supabase Auth's Google provider. In the **Supabase Test** Authentication URL Configuration:

- Set Site URL to the stable Preview origin above.
- Allow the exact application callback `https://pixzer-git-codex-sameboy-preview-iso-d03ce3-santi-bnts-projects.vercel.app/auth/confirm`.
- Keep invitation/recovery callbacks on the existing Test configuration as needed. Do not add a broad Vercel wildcard.

In Google Cloud, the Google Login OAuth client authorized redirect URI is the Supabase Test callback:

```text
https://zkgvbxcanjuqbnvrnnmc.supabase.co/auth/v1/callback
```

Do not substitute the pixzer app callback for that Google-provider callback. The app callback is the `redirect_to` controlled by Supabase's allow-list.

Drive uses its separate Test OAuth client and the existing `drive.file` scope. Add this exact URI to the `pixzer-drive-dev` OAuth client's authorized redirect URIs:

```text
https://pixzer-git-codex-sameboy-preview-iso-d03ce3-santi-bnts-projects.vercel.app/api/drive/callback
```

Google Picker does not add an OAuth scope. Do not broaden `drive.file`.

## Player origin and CSP

The app's Preview `frame-src` must contain exactly `https://pixzer-player-origin-preview.vercel.app`. The static player's `frame-ancestors` must authorize exactly the stable app Preview origin above. Keep the player on its separate origin and keep the current sandbox attributes. Do not authorize Vercel control-plane or live domains.

The build preflight checks the configured app frame origin and fetches `/sameboy-frame.html` from the public Preview player to confirm HTTP 200 and the expected parent origin in its CSP. A mismatch blocks the build.

## Deploy procedure

1. Develop on a feature branch and run focused tests plus `npm run lint` and `npm run typecheck`.
2. Open an integration PR targeting `codex/sameboy-preview-isolated-20261228`, not `main`. Keep the user's other changes out of the PR. GitHub CI runs on the PR; the isolated database workflow runs on PRs targeting this branch and on pushes to it.
3. The PR's Vercel deployment is only a candidate build. Its explicit `Preview PR candidate build only` log is not authenticated readiness and does not skip GitHub tests. Do not use its URL for OAuth, Drive, or Picker tests.
4. After the PR is integrated and the stable branch is updated, Vercel runs the complete Preview preflight against the persistent Test environment. A missing variable, wrong project, failed OAuth probe, missing migration-backed route, or player/CSP mismatch blocks the build.
5. Verify the stable deployment log ends with `Preview preflight passed`; use only the protected stable branch alias above for Google Login, Drive, Picker, and player checks. Vercel deployment URLs redirect to that alias before login.

## Preflight coverage

The stable-branch automated gate reports safe error codes only and never prints environment values. It checks:

- branch name, `VERCEL_BRANCH_URL`, and `NEXT_PUBLIC_SITE_URL` agree with the stable Preview;
- all named Supabase Test values are present and the project ref is exactly `zkgvbxcanjuqbnvrnnmc`;
- the Test Google provider is enabled and Supabase accepts an OAuth authorization start for the exact app callback;
- the Preview Drive client, existing encryption key, Drive flags, Picker configuration, and numeric Picker app ID are present;
- the app allows the exact player origin and the served player page returns 200 with the exact `frame-ancestors` parent;
- the Test PostgREST schema exposes every table and RPC used by current app routes. A missing route is reported as a pending/mismatched migration contract.

For an explicit migration-history comparison, link Supabase CLI only to project `zkgvbxcanjuqbnvrnnmc` and run `supabase migration list --linked`. Confirm each migration in `supabase/migrations` is applied to Test before deployment. Never use the Production project for this check. The Preflight's schema-route check runs automatically on every stable Preview build.

## Diagnosis and recovery

Read the Vercel build output for the first `Preview preflight blocked` code. It identifies the failed class without values:

- `preview-*origin*` or `preview-integration-branch-mismatch`: deploy from the stable branch and check the branch alias/site URL.
- `test-supabase-*` or `production-supabase-url-in-preview-scope`: restore the branch-scoped Test variables; do not copy Production credentials.
- `google-oauth-*`: check the Supabase Test Google provider and the exact Test redirect allow-list above; the Google Login client still redirects first to Supabase Test's `/auth/v1/callback`.
- `test-supabase-migrations-pending`: compare the named route with the migration that creates it; apply only to Test after review.
- `drive-*` or `google-picker-*`: check the Preview scope, API-key restriction, app ID, and the existing Test encryption key. Never rotate the encryption key to fix a missing value.
- `player-*csp*`: restore the exact app/player origins above in the Preview CSP configuration; do not add a wildcard.

## Database CI and migration changes

The isolated database workflow builds a temporary Supabase project (`pixzerci`) from every active migration, normalizes only the known legacy migration filenames, and copies every `supabase/tests/*.test.sql` suite. A new migration is accepted only when it has a timestamped filename; unknown legacy names, duplicate migration versions, failed `db reset`, any failed/missing pgTAP suite, or a result/count mismatch must fail CI. Do not edit the workflow to pin a suite list or assertion total. The same job then runs the storage quota, Drive upload lease, and Drive rate-limit concurrency tests against that disposable local stack. It never links or connects to hosted Test or Production.

When adding a migration, add its pgTAP coverage in the same PR where appropriate, run the isolated database workflow, and confirm the workflow log lists every suite and all concurrency checks. The `CI` workflow also runs on pushes to the stable integration branch so integration updates are validated independently of `main`.

For rollback, revert the integration branch to the last known-good Preview commit and redeploy that branch. Keep Test data and the existing Drive encryption key unchanged. This changes no Production deployment, domain, credential, or protection.
