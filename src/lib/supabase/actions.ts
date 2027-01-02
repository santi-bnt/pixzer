"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getPasswordSignInOutcome } from "@/features/auth/fragment-flow.mjs";
import { buildSupabaseGoogleOAuthOptions } from "@/features/auth/oauth-error-flow.mjs";
import { safeNextPath } from "@/features/auth/safe-next";
import { getSupabasePublicConfig } from "@/lib/supabase/config";
import { resolveSafePixzerRequestOrigin } from "@/lib/supabase/site-origin.mjs";
import { buildPasswordSignInDiagnostic } from "@/lib/supabase/password-sign-in-diagnostics.mjs";
import { createClient } from "@/lib/supabase/server";

export type PasswordSignInError =
  | "invalid-credentials"
  | "invite-required"
  | "unavailable";

export type PasswordSignInState = { error: PasswordSignInError | null };

function getSafeSupabaseErrorCode(error: unknown): string | null {
  if (!error || typeof error !== "object" || !("code" in error)) return null;

  const code = error.code;
  return typeof code === "string" && /^[a-z0-9_-]{1,64}$/i.test(code)
    ? code
    : null;
}

// Temporary diagnostics stay server-side and are disabled outside Vercel Preview.
function logPreviewPasswordSignInFailure(
  stage: string,
  errorCode: string | null = null,
): void {
  const diagnostic = buildPasswordSignInDiagnostic({
    vercelEnv: process.env.VERCEL_ENV,
    stage,
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
    hasSupabaseUrl: Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL),
    hasPublishableKey: Boolean(
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    ),
    errorCode,
  });

  if (diagnostic) {
    console.warn("[pixzer-auth-preview] password sign-in diagnostic", diagnostic);
  }
}

export async function signInWithPasswordAction(
  _previousState: PasswordSignInState,
  formData: FormData,
): Promise<PasswordSignInState> {
  const emailValue = formData.get("email");
  const passwordValue = formData.get("password");
  if (
    typeof emailValue !== "string" ||
    typeof passwordValue !== "string" ||
    !emailValue.trim() ||
    !passwordValue
  ) {
    return { error: "invalid-credentials" };
  }

  if (!getSupabasePublicConfig()) {
    logPreviewPasswordSignInFailure("missing_public_config");
    return { error: "unavailable" };
  }

  let supabase: Awaited<ReturnType<typeof createClient>>;
  let nextPath: string;
  try {
    supabase = await createClient();
  } catch (error) {
    logPreviewPasswordSignInFailure(
      "create_client",
      getSafeSupabaseErrorCode(error),
    );
    return { error: "unavailable" };
  }

  try {
    const { error } = await supabase.auth.signInWithPassword({
      email: emailValue.trim(),
      password: passwordValue,
    });
    if (error) {
      logPreviewPasswordSignInFailure(
        "sign_in_with_password",
        getSafeSupabaseErrorCode(error),
      );
      return { error: "invalid-credentials" };
    }
  } catch (error) {
    logPreviewPasswordSignInFailure(
      "sign_in_with_password",
      getSafeSupabaseErrorCode(error),
    );
    return { error: "unavailable" };
  }

  let verification: Awaited<ReturnType<typeof supabase.auth.getUser>>;
  try {
    verification = await supabase.auth.getUser();
  } catch (error) {
    logPreviewPasswordSignInFailure(
      "get_user",
      getSafeSupabaseErrorCode(error),
    );
    return { error: "unavailable" };
  }

  const {
    data: { user },
    error: userError,
  } = verification;
  if (userError || !user) {
    logPreviewPasswordSignInFailure(
      "get_user",
      getSafeSupabaseErrorCode(userError),
    );
  }
  const outcome = getPasswordSignInOutcome({
    credentialsAccepted: true,
    userVerified: !userError && Boolean(user),
    invitedAt: user?.invited_at,
  });

  try {
    if (outcome !== "authenticated") {
      await supabase.auth.signOut();
      return { error: outcome };
    }

    const nextValue = formData.get("next");
    nextPath = safeNextPath(
      typeof nextValue === "string" ? nextValue : null,
    );
  } catch {
    return { error: "unavailable" };
  }

  redirect(nextPath);
}

function getSafeOrigin(originHeader: string | null): string | null {
  return resolveSafePixzerRequestOrigin(originHeader, process.env);
}

/** Start Google OAuth with the request-bound PKCE cookie and a fixed callback route. */
export async function startGoogleOAuthAction(
  formData: FormData,
): Promise<void> {
  const nextValue = formData.get("next");
  const nextPath = safeNextPath(
    typeof nextValue === "string" ? nextValue : null,
  );

  if (!getSupabasePublicConfig()) {
    redirect(
      `/login?error=google-unavailable&next=${encodeURIComponent(nextPath)}`,
    );
  }

  const requestHeaders = await headers();
  const origin = getSafeOrigin(requestHeaders.get("origin"));
  if (!origin) {
    redirect(
      `/login?error=google-unavailable&next=${encodeURIComponent(nextPath)}`,
    );
  }

  const callbackUrl = new URL("/auth/confirm", origin);

  let authorizationUrl: string | null = null;
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: buildSupabaseGoogleOAuthOptions(callbackUrl.toString()),
    });

    if (!error && data.url) {
      authorizationUrl = data.url;
    }
  } catch {
    // Return the same public error for provider and network failures.
  }

  if (!authorizationUrl) {
    redirect(
      `/login?error=google-unavailable&next=${encodeURIComponent(nextPath)}`,
    );
  }

  const cookieStore = await cookies();
  cookieStore.set("pixzer-oauth-next", nextPath, {
    httpOnly: true,
    secure: origin.startsWith("https://"),
    sameSite: "lax",
    path: "/auth/confirm",
    maxAge: 600,
  });
  redirect(authorizationUrl);
}

export async function signOutAction(): Promise<void> {
  if (getSupabasePublicConfig()) {
    const supabase = await createClient();
    const { error } = await supabase.auth.signOut();
    if (error) throw new Error("Unable to end the current session.");
  }

  redirect("/login");
}
