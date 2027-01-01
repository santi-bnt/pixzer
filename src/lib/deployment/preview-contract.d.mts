export const PREVIEW_INTEGRATION_BRANCH: string;
export const PREVIEW_SITE_ORIGIN: string;
export const PREVIEW_SUPABASE_PROJECT_REF: string;
export const PREVIEW_PLAYER_ORIGIN: string;
export const REQUIRED_PREVIEW_RPC_NAMES: readonly string[];
export const REQUIRED_PREVIEW_TABLE_NAMES: readonly string[];
export function validatePreviewEnvironment(env: Record<string, string | undefined>): string[];
export function getMissingSupabaseApiRoutes(openApiDocument: unknown): string[];
