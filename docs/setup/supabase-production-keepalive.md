# Supabase production keep-alive

This workflow targets only production Supabase project `pxxtzjpjtigikolauxwc`. It is separate from [`supabase-test-keepalive.yml`](../../.github/workflows/supabase-test-keepalive.yml), runs at minute 43 every eight hours (00:43, 08:43, and 16:43 UTC), and also supports `workflow_dispatch`. The job is restricted to `main` and uses the GitHub Environment `pixzer-production`.

## Production database prerequisite — not applied

Read-only catalog inspection on 2026-12-27 confirmed that production does not have `public.pixzer_keepalive_probe()`. The test project does: it is immutable `SECURITY INVOKER` SQL with an empty `search_path`, returns `SELECT 1`, and grants `EXECUTE` to `anon` only. Production has `USAGE` on `public` for `anon`, so no schema grant is needed.

The proposed migration is [`20261227062209_pixzer_production_keepalive_probe.sql`](../../supabase/migrations/20261227062209_pixzer_production_keepalive_probe.sql). It creates the constant probe, revokes function privileges from `PUBLIC`, `anon`, `authenticated`, and `service_role`, and grants `EXECUTE` to `anon`. It touches no tables or user data. The SQL cannot intrinsically identify a Supabase project, so verify the dashboard project ref is `pxxtzjpjtigikolauxwc` before applying it. **This migration has not been applied. Obtain explicit production approval before applying it.**

Until that migration is applied, the workflow's RPC request is expected to fail and will report `SQL_EXECUTION` (typically HTTP 404). Do not treat a healthy project status or a successful HTTP response from another endpoint as a successful keep-alive.

## GitHub environment setup

Create a GitHub Actions Environment named `pixzer-production`. Restrict its deployment branch to `main`. Add only these environment secrets, copied from this project’s Supabase Dashboard → Project Settings → API:

| Secret                                 | Required value                                                                                        |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `PIXZER_PROD_SUPABASE_URL`             | `https://pxxtzjpjtigikolauxwc.supabase.co`                                                            |
| `PIXZER_PROD_SUPABASE_PUBLISHABLE_KEY` | A publishable `sb_publishable_...` key from the same project; the legacy `anon` key is also accepted. |

Do not use a database password, `service_role`, an `sb_secret_...` key, a management token, or a key from the test project. The workflow validates the exact production host and rejects keys other than publishable/legacy anon before making a request. It uses the key only in the `apikey` header and sends `POST /rest/v1/rpc/pixzer_keepalive_probe` with an empty JSON object. The workflow has no repository token permissions, no checkout step, and no third-party actions.

## Execution and diagnostics

After the migration is approved/applied and the environment secrets are present, run **Supabase production project keep-alive** manually on `main` from GitHub Actions. A successful run requires the RPC to return JSON integer `1`. The step summary records the project, probe outcome, and a safe failure class: `CONFIGURATION`, `CONNECTIVITY`, `AUTHENTICATION`, or `SQL_EXECUTION`. It does not print secret values or response bodies.

The schedule and `workflow_dispatch` only become active after this workflow is integrated into the default branch. This change is prepared on an independent development branch; it has not been merged or pushed to `main`.
