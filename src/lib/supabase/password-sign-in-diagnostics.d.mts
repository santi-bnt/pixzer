export type PasswordSignInDiagnosticInput = {
  vercelEnv: string | undefined;
  stage: string;
  supabaseUrl: string | undefined;
  hasSupabaseUrl: boolean;
  hasPublishableKey: boolean;
  errorCode: string | null;
};

export type PasswordSignInDiagnostic = {
  stage: string;
  errorCode: string | null;
  projectReference: string | null;
  configuration: {
    supabaseUrlPresent: boolean;
    supabasePublishableKeyPresent: boolean;
  };
};

export function buildPasswordSignInDiagnostic(
  input: PasswordSignInDiagnosticInput,
): PasswordSignInDiagnostic | null;
