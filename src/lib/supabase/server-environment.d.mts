export type SupabaseServerEnvironmentVariables = {
  NEXT_PUBLIC_PIXZER_TEST_SUPABASE_URL?: string;
  NEXT_PUBLIC_PIXZER_TEST_SUPABASE_PUBLISHABLE_KEY?: string;
  PIXZER_TEST_SUPABASE_SECRET_KEY?: string;
  SUPABASE_SECRET_KEY?: string;
  VERCEL_ENV?: string;
};

export function resolveSupabaseSecretKey(
  env: SupabaseServerEnvironmentVariables,
  nodeEnv: string | undefined,
  vercelEnv?: string,
): string | undefined;
