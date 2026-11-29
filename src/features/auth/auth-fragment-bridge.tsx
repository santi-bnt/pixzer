"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import {
  completeAuthFragment,
  hasAuthFragment,
} from "@/features/auth/fragment-flow.mjs";
import {
  getEmailAuthFlow,
  mapAuthFragmentError,
} from "@/features/auth/email-callback-flow.mjs";
import { createClient } from "@/lib/supabase/client";

type CallbackStatus = "verifying" | "invalid" | "unauthorized" | "unavailable";

const callbackPath = "/auth/fragment";

function navigateToError(error: string) {
  window.location.replace(`/login?error=${error}`);
}

export function AuthFragmentBridge() {
  const pathname = usePathname();
  const handled = useRef(false);
  const [status, setStatus] = useState<CallbackStatus>("verifying");
  const isCallbackPage = pathname === callbackPath;

  useEffect(() => {
    if (!isCallbackPage) {
      if (hasAuthFragment(window.location.hash)) {
        // URL fragments stay in the browser; the request to this path has no token.
        const flow = getEmailAuthFlow(new URLSearchParams(window.location.search));
        const callback = new URL(callbackPath, window.location.origin);
        if (flow) callback.searchParams.set("flow", flow);
        window.location.replace(
          `${callback.pathname}${callback.search}${window.location.hash}`,
        );
      }
      return;
    }

    if (handled.current) return;
    handled.current = true;

    const fragment = window.location.hash;
    const emailFlow = getEmailAuthFlow(
      new URLSearchParams(window.location.search),
    );
    window.history.replaceState(window.history.state, "", callbackPath);
    const fragmentError = mapAuthFragmentError(fragment, emailFlow);
    if (fragmentError) {
      navigateToError(fragmentError);
      return;
    }

    void (async () => {
      try {
        const supabase = createClient();
        const result = await completeAuthFragment(fragment, {
          setSession: (session) => supabase.auth.setSession(session),
          getUser: async () => {
            const {
              data: { user },
              error,
            } = await supabase.auth.getUser();
            return { user, error };
          },
          signOut: () => supabase.auth.signOut(),
        });

        if (result.status === "invalid") {
          setStatus("invalid");
          navigateToError("invalid-link");
          return;
        }
        if (result.status === "unavailable") {
          setStatus("unavailable");
          navigateToError("auth-unavailable");
          return;
        }
        if (result.status === "unauthorized") {
          setStatus("unauthorized");
          navigateToError("invite-required");
          return;
        }

        // A full navigation sends the newly written SSR cookies to the destination.
        window.location.replace(result.destination);
      } catch {
        setStatus("unavailable");
        navigateToError("auth-unavailable");
      }
    })();
  }, [isCallbackPage]);

  if (!isCallbackPage) return null;

  const message = {
    verifying: "Verifying your secure sign-in link…",
    invalid: "This sign-in link is invalid or expired.",
    unauthorized: "This account does not have an invitation.",
    unavailable: "Sign-in is temporarily unavailable. Please try again.",
  }[status];

  return (
    <main className="grid-glow grid min-h-screen place-items-center px-5 py-10">
      <p aria-live="polite" className="panel rounded-2xl px-6 py-5 text-sm">
        {message}
      </p>
    </main>
  );
}
