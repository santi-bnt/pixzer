export type EmailAuthFlow = "invite" | "recovery";

export function getEmailAuthFlow(
  searchParams: URLSearchParams,
): EmailAuthFlow | null;
export function mapAuthCodeExchangeError(
  flow: EmailAuthFlow | null,
  errorCode: string | null,
): string;
export function mapAuthFragmentError(
  fragment: string,
  flow?: EmailAuthFlow | null,
): string | null;
export function getPasswordRecoveryRequestAuthOptions(): {
  flowType: "implicit";
  autoRefreshToken: false;
  persistSession: false;
  detectSessionInUrl: false;
};
