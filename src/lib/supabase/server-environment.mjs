function usesTestSupabase(env, nodeEnv, vercelEnv) {
  if (vercelEnv === "production") return false;
  if (vercelEnv === "preview") return true;
  return (
    nodeEnv === "development" ||
    Boolean(
      env.NEXT_PUBLIC_PIXZER_TEST_SUPABASE_URL ||
        env.NEXT_PUBLIC_PIXZER_TEST_SUPABASE_PUBLISHABLE_KEY ||
        env.PIXZER_TEST_SUPABASE_SECRET_KEY,
    )
  );
}

export function resolveSupabaseSecretKey(env, nodeEnv, vercelEnv = env.VERCEL_ENV) {
  return usesTestSupabase(env, nodeEnv, vercelEnv)
    ? env.PIXZER_TEST_SUPABASE_SECRET_KEY
    : env.SUPABASE_SECRET_KEY;
}
