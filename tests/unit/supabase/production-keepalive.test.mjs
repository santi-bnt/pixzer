import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import test from "node:test";

const workflowPath = ".github/workflows/supabase-production-keepalive.yml";
const migrationPath =
  "supabase/migrations/20261227062209_pixzer_production_keepalive_probe.sql";
const workflow = readFileSync(workflowPath, "utf8");
const migration = readFileSync(migrationPath, "utf8");
const ciPreparation = readFileSync("scripts/prepare-supabase-ci.mjs", "utf8");
const scriptMatch = workflow.match(
  /node --input-type=module <<'NODE'\r?\n([\s\S]*?)\r?\n\s*NODE\s*\r?\n/,
);

assert.ok(scriptMatch, "workflow embeds its Node probe script");
const probeScript = scriptMatch[1];
const expectedOrigin = "https://pxxtzjpjtigikolauxwc.supabase.co";
const publishableKey = "sb_publishable_local_probe_test_key_12345";
const anonKey = `header.${Buffer.from(JSON.stringify({ role: "anon" })).toString("base64url")}.signature`;

function runProbe({
  url = expectedOrigin,
  key = publishableKey,
  fetchBody = `
    if (String(url) !== "${expectedOrigin}/rest/v1/rpc/pixzer_keepalive_probe") return new Response("unexpected origin", { status: 500 });
    if (init.method !== "POST" || init.headers.apikey !== process.env.PIXZER_PROD_SUPABASE_PUBLISHABLE_KEY || init.body !== "{}") return new Response("invalid request", { status: 500 });
    return new Response("1", { status: 200, headers: { "content-type": "application/json" } });
  `,
} = {}) {
  const script = `globalThis.fetch = async (url, init) => {\n${fetchBody}\n};\n${probeScript}`;
  const env = {
    ...process.env,
    PIXZER_PROD_SUPABASE_URL: url,
    PIXZER_PROD_SUPABASE_PUBLISHABLE_KEY: key,
  };
  delete env.GITHUB_OUTPUT;
  const result = spawnSync(
    process.execPath,
    ["--input-type=module", "--eval", script],
    { env, encoding: "utf8", timeout: 5_000 },
  );
  return {
    status: result.status,
    output: `${result.stdout ?? ""}${result.stderr ?? ""}`,
  };
}

test("production workflow is isolated, scheduled apart from Test, and uses only named public-key secrets", () => {
  assert.match(workflow, /cron: "43 \*\/8 \* \* \*"/);
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /environment: pixzer-production/);
  assert.match(workflow, /github\.ref == 'refs\/heads\/main'/);
  assert.match(workflow, /permissions: \{\}/);
  assert.match(workflow, /PIXZER_PROD_SUPABASE_URL:/);
  assert.match(workflow, /PIXZER_PROD_SUPABASE_PUBLISHABLE_KEY:/);
  assert.match(workflow, /sb_publishable_/);
  assert.match(workflow, /legacyRole !== "anon"/);
  assert.match(workflow, /\/rest\/v1\/rpc\/pixzer_keepalive_probe/);
  assert.match(workflow, /result !== 1/);
  assert.doesNotMatch(
    workflow,
    /PIXZER_TEST_SUPABASE|SERVICE_ROLE|sb_secret_/i,
  );
  assert.doesNotMatch(workflow, /actions\/checkout/);
  assert.match(
    ciPreparation,
    /\[\s*"20261227062209_pixzer_production_keepalive_probe\.sql",\s*"20261227062209_pixzer_production_keepalive_probe\.sql",?\s*\]/,
  );
  assert.match(workflow, /CONFIGURATION/);
  assert.match(workflow, /CONNECTIVITY/);
  assert.match(workflow, /AUTHENTICATION/);
  assert.match(workflow, /SQL_EXECUTION/);
});

test("production migration is idempotent, read-only at runtime, and grants anon only", () => {
  assert.match(
    migration,
    /create or replace function public\.pixzer_keepalive_probe\(\)/i,
  );
  assert.match(migration, /returns integer/i);
  assert.match(migration, /language sql/i);
  assert.match(migration, /immutable/i);
  assert.match(migration, /parallel safe/i);
  assert.match(migration, /security invoker/i);
  assert.match(migration, /set search_path = ''/i);
  assert.match(migration, /select 1;/i);
  assert.match(
    migration,
    /revoke all on function public\.pixzer_keepalive_probe\(\)\s+from public, anon, authenticated, service_role;/i,
  );
  assert.match(
    migration,
    /grant execute on function public\.pixzer_keepalive_probe\(\) to anon;/i,
  );
  assert.doesNotMatch(
    migration,
    /\b(insert|update|delete|truncate|alter table)\b/i,
  );
});

test("probe sends a real read-only RPC request and accepts the expected integer", () => {
  const result = runProbe();
  assert.equal(result.status, 0, result.output);
  assert.match(
    result.output,
    /Read-only SQL RPC succeeded for project pxxtzjpjtigikolauxwc/,
  );
});

test("probe accepts a legacy anon JWT key without logging the key", () => {
  const result = runProbe({ key: anonKey });
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /Read-only SQL RPC succeeded/);
  assert.doesNotMatch(
    result.output,
    new RegExp(anonKey.replaceAll(".", "\\.")),
  );
});

test("probe rejects a wrong project URL before making a request", () => {
  const result = runProbe({ url: "https://zkgvbxcanjuqbnvrnnmc.supabase.co" });
  assert.equal(result.status, 1);
  assert.match(result.output, /CONFIGURATION::Supabase URL does not match/);
  assert.doesNotMatch(result.output, /unexpected origin|invalid request/);
});

test("probe rejects privileged or unrecognized keys before making a request", () => {
  for (const key of [
    "sb_secret_not_for_workflow_12345",
    "sb_publishable_short",
  ]) {
    const result = runProbe({ key });
    assert.equal(result.status, 1);
    assert.match(
      result.output,
      /CONFIGURATION::Only a publishable key or legacy anon key is permitted/,
    );
    assert.doesNotMatch(result.output, new RegExp(key.replaceAll(".", "\\.")));
  }
  const serviceKey = `header.${Buffer.from(JSON.stringify({ role: "service_role" })).toString("base64url")}.signature`;
  const result = runProbe({ key: serviceKey });
  assert.equal(result.status, 1);
  assert.match(result.output, /CONFIGURATION/);
  assert.doesNotMatch(
    result.output,
    new RegExp(serviceKey.replaceAll(".", "\\.")),
  );
});

test("probe classifies connectivity, authentication, SQL failures, and wrong results without response bodies", () => {
  const connectivity = runProbe({
    fetchBody:
      "throw new Error(process.env.PIXZER_PROD_SUPABASE_PUBLISHABLE_KEY);",
  });
  assert.equal(connectivity.status, 1);
  assert.match(connectivity.output, /CONNECTIVITY::Could not reach/);
  assert.doesNotMatch(connectivity.output, /sb_publishable_/);

  const authentication = runProbe({
    fetchBody: 'return new Response("sensitive body", { status: 403 });',
  });
  assert.equal(authentication.status, 1);
  assert.match(authentication.output, /AUTHENTICATION::Supabase rejected/);
  assert.doesNotMatch(authentication.output, /sensitive body/);

  const sql = runProbe({
    fetchBody: 'return new Response("sensitive body", { status: 404 });',
  });
  assert.equal(sql.status, 1);
  assert.match(sql.output, /SQL_EXECUTION::Read-only RPC failed with HTTP 404/);
  assert.doesNotMatch(sql.output, /sensitive body/);

  const wrongResult = runProbe({
    fetchBody: 'return new Response("2", { status: 200 });',
  });
  assert.equal(wrongResult.status, 1);
  assert.match(
    wrongResult.output,
    /SQL_EXECUTION::Read-only RPC returned an unexpected result/,
  );
});
