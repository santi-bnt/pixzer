import assert from "node:assert/strict";
import test from "node:test";
import {
  getEmailAuthFlow,
  getPasswordRecoveryRequestAuthOptions,
  mapAuthCodeExchangeError,
  mapAuthFragmentError,
} from "../../../src/features/auth/email-callback-flow.mjs";

test("classifies recovery and invitation callbacks without confusing Google OAuth", () => {
  assert.equal(
    getEmailAuthFlow(new URLSearchParams("type=recovery&next=%2Freset-password")),
    "recovery",
  );
  assert.equal(
    getEmailAuthFlow(new URLSearchParams("next=%2Freset-password")),
    "recovery",
  );
  assert.equal(
    getEmailAuthFlow(new URLSearchParams("type=invite&next=%2Fregister")),
    "invite",
  );
  assert.equal(
    getEmailAuthFlow(new URLSearchParams("next=%2Flibrary")),
    null,
  );
});

test("recovery exchange errors are invalid-link while Google errors retain OAuth mapping", () => {
  assert.equal(mapAuthCodeExchangeError("recovery", "bad_code_verifier"), "invalid-link");
  assert.equal(mapAuthCodeExchangeError("invite", "flow_state_not_found"), "invalid-link");
  assert.equal(mapAuthCodeExchangeError(null, "bad_code_verifier"), "oauth-session-failed");
});

test("fragment errors use the email flow context and never display a Google error", () => {
  const expiredRecovery = "#error=access_denied&error_code=otp_expired";
  const deniedGoogle = "#error=access_denied&error_code=access_denied";

  assert.equal(mapAuthFragmentError(expiredRecovery, "recovery"), "invalid-link");
  assert.equal(mapAuthFragmentError(expiredRecovery, "invite"), "invalid-link");
  assert.equal(mapAuthFragmentError(deniedGoogle), "google-access-denied");
  assert.equal(mapAuthFragmentError("#access_token=token&refresh_token=refresh&type=recovery"), null);
});

test("only the one-shot recovery request opts out of PKCE and session persistence", () => {
  assert.deepEqual(getPasswordRecoveryRequestAuthOptions(), {
    flowType: "implicit",
    autoRefreshToken: false,
    persistSession: false,
    detectSessionInUrl: false,
  });
});
