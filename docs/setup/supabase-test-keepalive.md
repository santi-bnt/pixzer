# Supabase test project keep-alive

This workflow is only for the dedicated Supabase test project `pixzer-drive-test` (`zkgvbxcanjuqbnvrnnmc`). It calls the test-only `public.pixzer_keepalive_probe()` PostgREST RPC, which executes `SELECT 1` as `SECURITY INVOKER`. It reads no tables, writes no rows, creates no objects during a run, and has no elevated key. The helper grants `EXECUTE` only to the anonymous API role and returns a constant.

The helper SQL lives under `supabase/test-support/`, not `supabase/migrations/`, so it cannot be swept into production's migration history. The isolated database CI job installs this helper only in its disposable local database and runs its pgTAP contract. To use the hosted keep-alive, apply that exact SQL to the test project only after approval; do not apply it to `pxxtzjpjtigikolauxwc` or any production project.

## GitHub configuration

After this workflow is merged to the repository's default branch (`main`), create the GitHub Actions environment `pixzer-drive-test`, restrict it to the `main` branch, and add these environment secrets:

| Secret name | Value source |
| --- | --- |
| `PIXZER_TEST_SUPABASE_URL` | The project URL from Supabase Dashboard → `pixzer-drive-test` → Project Settings → API. It must be `https://zkgvbxcanjuqbnvrnnmc.supabase.co`. |
| `PIXZER_TEST_SUPABASE_PUBLISHABLE_KEY` | A publishable (`sb_publishable_...`) key from that same project's API Keys page. A legacy `anon` key is accepted. |

Do not add a database password, `service_role`, `sb_secret_...`, Management API token, or any production credential. The job validates the exact URL host before it sends the request and sends the key only in the `apikey` header. It does not check out the repository or use third-party actions.

The cron is `17 */8 * * *` (UTC), at 00:17, 08:17, and 16:17. `workflow_dispatch` is also available, but the job is restricted to `main`. A failed query makes the run fail and writes a safe message to its Actions summary. GitHub failure email/notifications depend on each user's repository notification settings.

## Limits and cost

The Supabase MCP currently reports the test project as `ACTIVE_HEALTHY` and its organization plan as `free`; no restore operation is needed. The repository is currently public, so GitHub's standard `ubuntu-latest` hosted runner is free for this workflow. The probe makes one small read-only API/Postgres request per scheduled run and enables no paid Supabase feature or billing. If the repository becomes private, Actions usage will follow the account's included allowance and billing settings.

This is only an inactivity-reduction measure, not an uptime or no-pause guarantee. Supabase may still pause Free projects based on its inactivity policy. GitHub scheduled runs can be delayed or dropped during load, and scheduled workflows run only when the workflow exists on the default branch. For a public repository, GitHub may disable scheduled workflows after 60 days without repository activity. See [Supabase project pausing](https://supabase.com/docs/guides/platform/free-project-pausing), [Supabase billing](https://supabase.com/docs/guides/platform/billing-on-supabase), and [GitHub scheduled events](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows).
