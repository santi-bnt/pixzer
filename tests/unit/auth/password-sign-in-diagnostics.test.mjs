import assert from "node:assert/strict";
import test from "node:test";
import { buildPasswordSignInDiagnostic } from "../../../src/lib/supabase/password-sign-in-diagnostics.mjs";

const previewInput = {
  vercelEnv: "preview",
  stage: "sign_in_with_password",
  supabaseUrl: "https://zkgvbxcanjuqbnvrnnmc.supabase.co",
  hasSupabaseUrl: true,
  hasPublishableKey: true,
  errorCode: "invalid_credentials",
};

test("password sign-in diagnostics are emitted only in Vercel Preview", () => {
  assert.equal(
    buildPasswordSignInDiagnostic({ ...previewInput, vercelEnv: "production" }),
    null,
  );
  assert.equal(
    buildPasswordSignInDiagnostic({ ...previewInput, vercelEnv: "development" }),
    null,
  );
  assert.deepEqual(buildPasswordSignInDiagnostic(previewInput), {
    stage: "sign_in_with_password",
    errorCode: "invalid_credentials",
    projectReference: "zkgvbxcanjuqbnvrnnmc",
    configuration: {
      supabaseUrlPresent: true,
      supabasePublishableKeyPresent: true,
    },
  });
});

test("diagnostics include only stage, safe code, public project reference, and config presence", () => {
  const diagnostic = buildPasswordSignInDiagnostic({
    ...previewInput,
    stage: "create_client",
    errorCode: "invalid_code!private-value",
  });

  assert.deepEqual(diagnostic, {
    stage: "create_client",
    errorCode: null,
    projectReference: "zkgvbxcanjuqbnvrnnmc",
    configuration: {
      supabaseUrlPresent: true,
      supabasePublishableKeyPresent: true,
    },
  });
  assert.equal(JSON.stringify(diagnostic).includes("private-value"), false);
  assert.equal("email" in diagnostic, false);
  assert.equal("password" in diagnostic, false);
  assert.equal("token" in diagnostic, false);
  assert.equal("key" in diagnostic, false);
});

test("project reference is omitted for unrecognized and malformed public URLs", () => {
  for (const supabaseUrl of [
    "https://db.example.test",
    "not-a-url",
    undefined,
  ]) {
    const diagnostic = buildPasswordSignInDiagnostic({
      ...previewInput,
      supabaseUrl,
    });
    assert.equal(diagnostic.projectReference, null);
  }
});

test("missing public variables are reported as presence flags only", () => {
  assert.deepEqual(
    buildPasswordSignInDiagnostic({
      ...previewInput,
      stage: "missing_public_config",
      supabaseUrl: undefined,
      hasSupabaseUrl: false,
      hasPublishableKey: false,
      errorCode: null,
    }),
    {
      stage: "missing_public_config",
      errorCode: null,
      projectReference: null,
      configuration: {
        supabaseUrlPresent: false,
        supabasePublishableKeyPresent: false,
      },
    },
  );
});
