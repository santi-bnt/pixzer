function usesTestSupabase(env, nodeEnv, vercelEnv) {
  if (vercelEnv === "production") return false;
  if (vercelEnv === "preview") return true;
  return (
    nodeEnv === "development" ||
    Boolean(
      env.NEXT_PUBLIC_PIXZER_TEST_SUPABASE_URL ||
        env.NEXT_PUBLIC_PIXZER_TEST_SUPABASE_PUBLISHABLE_KEY,
    )
  );
}

export function resolveSupabasePublicEnvironment(env, nodeEnv, vercelEnv) {
  if (usesTestSupabase(env, nodeEnv, vercelEnv)) {
    return {
      url: env.NEXT_PUBLIC_PIXZER_TEST_SUPABASE_URL,
      publishableKey: env.NEXT_PUBLIC_PIXZER_TEST_SUPABASE_PUBLISHABLE_KEY,
    };
  }

  return {
    url: env.NEXT_PUBLIC_SUPABASE_URL,
    publishableKey: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  };
}
