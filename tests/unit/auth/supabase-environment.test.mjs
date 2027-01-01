import assert from "node:assert/strict";
import test from "node:test";
import {
  resolveSupabasePublicEnvironment,
} from "../../../src/lib/supabase/environment.mjs";
import { resolveSupabaseSecretKey } from "../../../src/lib/supabase/server-environment.mjs";

const env = {
  NEXT_PUBLIC_PIXZER_TEST_SUPABASE_URL:
    "https://zkgvbxcanjuqbnvrnnmc.supabase.co",
  NEXT_PUBLIC_PIXZER_TEST_SUPABASE_PUBLISHABLE_KEY: "test-publishable",
  PIXZER_TEST_SUPABASE_SECRET_KEY: "test-secret",
  NEXT_PUBLIC_SUPABASE_URL: "https://production-project.supabase.co",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "production-publishable",
  SUPABASE_SECRET_KEY: "production-secret",
};

test("local development uses only the named test Supabase variables", () => {
  assert.deepEqual(resolveSupabasePublicEnvironment(env, "development"), {
    url: env.NEXT_PUBLIC_PIXZER_TEST_SUPABASE_URL,
    publishableKey: env.NEXT_PUBLIC_PIXZER_TEST_SUPABASE_PUBLISHABLE_KEY,
  });
  assert.equal(resolveSupabaseSecretKey(env, "development"), "test-secret");
});

test("local production-mode command still selects test vars when present", () => {
  assert.deepEqual(resolveSupabasePublicEnvironment(env, "production"), {
    url: env.NEXT_PUBLIC_PIXZER_TEST_SUPABASE_URL,
    publishableKey: env.NEXT_PUBLIC_PIXZER_TEST_SUPABASE_PUBLISHABLE_KEY,
  });
  assert.equal(resolveSupabaseSecretKey(env, "production"), "test-secret");
});

test("local development fails closed instead of falling back to other keys", () => {
  assert.deepEqual(
    resolveSupabasePublicEnvironment(
      {
        NEXT_PUBLIC_SUPABASE_URL: env.NEXT_PUBLIC_SUPABASE_URL,
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
          env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
      },
      "development",
    ),
    { url: undefined, publishableKey: undefined },
  );
  assert.equal(
    resolveSupabaseSecretKey(
      {
        PIXZER_TEST_SUPABASE_URL: undefined,
        NEXT_PUBLIC_SUPABASE_SECRET_KEY: undefined,
        SUPABASE_SECRET_KEY: "wrong-secret",
      },
      "development",
    ),
    undefined,
  );
});

test("non-development deployments keep their existing deployment variables", () => {
  const deploymentEnv = {
    NEXT_PUBLIC_SUPABASE_URL: env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
      env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    SUPABASE_SECRET_KEY: env.SUPABASE_SECRET_KEY,
  };
  assert.deepEqual(
    resolveSupabasePublicEnvironment(deploymentEnv, "production"),
    {
      url: deploymentEnv.NEXT_PUBLIC_SUPABASE_URL,
      publishableKey: deploymentEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    },
  );
  assert.equal(
    resolveSupabaseSecretKey(deploymentEnv, "production"),
    "production-secret",
  );
});

test("Vercel Production never selects test project credentials, even if test variables are present", () => {
  assert.deepEqual(resolveSupabasePublicEnvironment(env, "production", "production"), {
    url: env.NEXT_PUBLIC_SUPABASE_URL,
    publishableKey: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  });
  assert.equal(resolveSupabaseSecretKey(env, "production", "production"), "production-secret");
  assert.equal(resolveSupabaseSecretKey({ PIXZER_TEST_SUPABASE_SECRET_KEY: "stray-test-secret", SUPABASE_SECRET_KEY: "production-secret" }, "production", "production"), "production-secret");
});

test("Vercel Preview selects the Test secret when branch-scoped Test public config is present", () => {
  assert.equal(resolveSupabaseSecretKey(env, "production", "preview"), "test-secret");
  assert.equal(
    resolveSupabaseSecretKey(
      { ...env, PIXZER_TEST_SUPABASE_SECRET_KEY: undefined },
      "production",
      "preview",
    ),
    undefined,
  );
});

test("Vercel Preview always selects only named Test public and server credentials", () => {
  const previewWithOnlyGenericVariables = {
    NEXT_PUBLIC_SUPABASE_URL: env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    SUPABASE_SECRET_KEY: env.SUPABASE_SECRET_KEY,
  };

  assert.deepEqual(
    resolveSupabasePublicEnvironment(
      previewWithOnlyGenericVariables,
      "production",
      "preview",
    ),
    { url: undefined, publishableKey: undefined },
  );
  assert.equal(
    resolveSupabaseSecretKey(
      previewWithOnlyGenericVariables,
      "production",
      "preview",
    ),
    undefined,
  );
});

test("privileged Preview client selects the Test secret even when only secret variables are passed", () => {
  const privilegedClientEnvironment = {
    PIXZER_TEST_SUPABASE_SECRET_KEY: env.PIXZER_TEST_SUPABASE_SECRET_KEY,
    SUPABASE_SECRET_KEY: env.SUPABASE_SECRET_KEY,
  };

  assert.equal(
    resolveSupabaseSecretKey(privilegedClientEnvironment, "production", "preview"),
    env.PIXZER_TEST_SUPABASE_SECRET_KEY,
  );
});

test("partial test-project configuration never falls back to generic credentials", () => {
  const partialTestEnv = {
    ...env,
    NEXT_PUBLIC_PIXZER_TEST_SUPABASE_PUBLISHABLE_KEY: undefined,
    PIXZER_TEST_SUPABASE_SECRET_KEY: undefined,
  };
  assert.deepEqual(
    resolveSupabasePublicEnvironment(partialTestEnv, "production"),
    { url: env.NEXT_PUBLIC_PIXZER_TEST_SUPABASE_URL, publishableKey: undefined },
  );
  assert.equal(resolveSupabaseSecretKey(partialTestEnv, "production"), undefined);
});
