import assert from "node:assert/strict";
import test from "node:test";
import { getCanonicalLocalOrigin } from "../../../src/lib/supabase/local-origin.mjs";

test("local aliases redirect to the configured localhost origin in development", () => {
  assert.equal(
    getCanonicalLocalOrigin(
      "http://127.0.0.1:3000/login?next=%2Flibrary",
      "http://localhost:3000",
      "development",
    ),
    "http://localhost:3000",
  );
  assert.equal(
    getCanonicalLocalOrigin(
      "http://localhost:3000/login",
      "http://localhost:3000",
      "development",
    ),
    null,
  );
});

test("canonical origin redirects are disabled outside local development", () => {
  assert.equal(
    getCanonicalLocalOrigin(
      "http://127.0.0.1:3000/login",
      "http://localhost:3000",
      "production",
    ),
    null,
  );
  assert.equal(
    getCanonicalLocalOrigin(
      "https://pixzer.example/login",
      "https://pixzer.example",
      "development",
    ),
    null,
  );
});

test("untrusted or malformed configured origins do not create redirects", () => {
  assert.equal(
    getCanonicalLocalOrigin(
      "http://127.0.0.1:3000/login",
      "https://example.invalid",
      "development",
    ),
    null,
  );
  assert.equal(
    getCanonicalLocalOrigin(
      "http://127.0.0.1:3000/login",
      "not a URL",
      "development",
    ),
    null,
  );
});
