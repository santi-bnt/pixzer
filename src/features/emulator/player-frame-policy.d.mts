export function resolvePlayerFrameOrigin(
  configuredOrigin: unknown,
  nodeEnvironment: string | undefined,
  vercelEnvironment?: string | undefined,
): string | null;

export function playerFrameSourcePolicy(
  configuredOrigin: unknown,
  nodeEnvironment: string | undefined,
  vercelEnvironment?: string | undefined,
  configuredSameBoyOrigin?: unknown,
): string;
