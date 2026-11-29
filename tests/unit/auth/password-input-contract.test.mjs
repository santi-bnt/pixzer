import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

const component = await read("../../../src/components/password-input.tsx");
const login = await read("../../../src/features/auth/login-form.tsx");
const invite = await read(
  "../../../src/features/auth/invite-password-form.tsx",
);
const recovery = await read(
  "../../../src/features/auth/password-recovery-forms.tsx",
);

test("password visibility defaults to hidden and labels each toggle accessibly", () => {
  assert.match(component, /useState\(false\)/);
  assert.match(component, /visible \? "text" : "password"/);
  assert.match(component, /visible \? "Hide password" : "Show password"/);
  assert.match(component, /aria-pressed=\{visible\}/);
  assert.match(component, /type="button"/);
});

test("login, invite, recovery, and confirmation fields share independent controls", () => {
  for (const form of [login, invite, recovery]) {
    assert.match(form, /import \{ PasswordInput \}/);
    assert.doesNotMatch(form, /type="password"/);
  }

  assert.equal((login.match(/<PasswordInput/g) ?? []).length, 1);
  assert.equal((invite.match(/<PasswordInput/g) ?? []).length, 2);
  assert.equal((recovery.match(/<PasswordInput/g) ?? []).length, 2);
});

test("invitation and password update validation still require 12 characters", () => {
  assert.match(invite, /password\.length < 12/);
  assert.match(invite, /minLength=\{12\}/);
  assert.match(recovery, /password\.length < 12/);
  assert.match(recovery, /minLength=\{12\}/);
});

test("landing navigation keeps sign-in available and identifies invite-only access", async () => {
  const page = await read("../../../src/app/page.tsx");
  assert.match(page, /href="\/login"[\s\S]*?Sign in/);
  assert.doesNotMatch(page, /Sign in[\s\S]{0,80}hidden/);
  assert.match(page, /Accept invite/);
  assert.match(page, /Accept an invitation/);
  assert.match(page, /Invitation-only access/);
});
