import "server-only";
import { resolveSafePixzerRequestOrigin } from "@/lib/supabase/site-origin.mjs";

export function isSameOriginMutation(request: Request): boolean {
  return Boolean(
    resolveSafePixzerRequestOrigin(request.headers.get("origin"), process.env),
  );
}

export function privateJson(
  payload: Record<string, unknown>,
  status = 200,
): Response {
  return Response.json(payload, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      Vary: "Cookie, Origin",
    },
  });
}

export function isJsonRequest(request: Request): boolean {
  return request.headers.get("content-type")?.split(";")[0]?.trim() === "application/json";
}
