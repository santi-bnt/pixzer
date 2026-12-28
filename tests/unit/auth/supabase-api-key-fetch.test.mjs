import test from "node:test";
import assert from "node:assert/strict";
import { createServerApiKeyFetch } from "../../../src/lib/supabase/server-api-key-fetch.mjs";

test("server API-key transport strips bearer auth and uses a non-browser agent", async () => {
  let observedHeaders;
  const transport = createServerApiKeyFetch(async (_input, init) => {
    observedHeaders = new Headers(init.headers);
    return new Response(null, { status: 200 });
  });

  await transport("https://test.supabase.co/rest/v1/profiles", {
    headers: {
      apikey: "fixture-key-for-test",
      Authorization: "Bearer fixture-key-for-test",
      Accept: "application/json",
    },
  });

  assert.equal(observedHeaders.has("authorization"), false);
  assert.equal(observedHeaders.get("apikey"), "fixture-key-for-test");
  assert.equal(observedHeaders.get("user-agent"), "pixzer-local-backend/1.0");
});
