export type SupabaseEnvironmentVariables = {
  NEXT_PUBLIC_PIXZER_TEST_SUPABASE_URL?: string;
  NEXT_PUBLIC_PIXZER_TEST_SUPABASE_PUBLISHABLE_KEY?: string;
  NEXT_PUBLIC_SUPABASE_URL?: string;
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?: string;
  VERCEL_ENV?: string;
  SUPABASE_SECRET_KEY?: string;
};

export function resolveSupabasePublicEnvironment(
  env: SupabaseEnvironmentVariables,
  nodeEnv: string | undefined,
  vercelEnv?: string,
): { url: string | undefined; publishableKey: string | undefined };
