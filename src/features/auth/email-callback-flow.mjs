import {
  mapOAuthCodeExchangeError,
  mapOAuthFragmentError,
} from "./oauth-error-flow.mjs";

const emailAuthFlows = new Set(["invite", "recovery"]);

/** Classify email callbacks before treating an untyped code as Google OAuth. */
export function getEmailAuthFlow(searchParams) {
  const explicitFlow = searchParams.get("flow");
  if (emailAuthFlows.has(explicitFlow)) return explicitFlow;

  const type = searchParams.get("type");
  if (emailAuthFlows.has(type)) return type;

  const next = searchParams.get("next");
  if (next === "/reset-password") return "recovery";
  if (next === "/register") return "invite";
  return null;
}

/** Email-link failures must never be rendered as Google OAuth failures. */
export function mapAuthCodeExchangeError(flow, errorCode) {
  if (emailAuthFlows.has(flow)) return "invalid-link";
  return mapOAuthCodeExchangeError(errorCode);
}

/** Error fragments are mapped using the known email flow when available. */
export function mapAuthFragmentError(fragment, flow = null) {
  const params = new URLSearchParams(
    typeof fragment === "string" ? fragment.replace(/^#/, "") : "",
  );
  const hasError = params.has("error") || params.has("error_code");
  if (!hasError) return null;

  const fragmentType = params.get("type");
  const resolvedFlow = flow ?? (emailAuthFlows.has(fragmentType) ? fragmentType : null);
  if (emailAuthFlows.has(resolvedFlow)) return "invalid-link";
  return mapOAuthFragmentError(fragment);
}

/** Isolated one-shot client options; ordinary login and OAuth remain PKCE. */
export function getPasswordRecoveryRequestAuthOptions() {
  return {
    flowType: "implicit",
    autoRefreshToken: false,
    persistSession: false,
    detectSessionInUrl: false,
  };
}
