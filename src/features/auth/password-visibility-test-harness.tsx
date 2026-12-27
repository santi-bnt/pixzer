"use client";

import { LoginForm } from "@/features/auth/login-form";
import { InvitePasswordForm } from "@/features/auth/invite-password-form";
import { PasswordUpdateForm } from "@/features/auth/password-recovery-forms";

export function PasswordVisibilityTestHarness() {
  return (
    <main className="mx-auto grid w-full max-w-xl gap-8 p-8">
      <section aria-labelledby="test-login-heading">
        <h1 id="test-login-heading">Login form</h1>
        <LoginForm nextPath="/" />
      </section>
      <section aria-labelledby="test-invite-heading">
        <h2 id="test-invite-heading">Invite form</h2>
        <InvitePasswordForm email="fixture@example.invalid" />
      </section>
      <section aria-labelledby="test-recovery-heading">
        <h2 id="test-recovery-heading">Password recovery form</h2>
        <PasswordUpdateForm />
      </section>
    </main>
  );
}
