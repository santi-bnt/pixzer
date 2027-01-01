import { NextResponse } from "next/server";
import { getAuthorizedUser } from "@/lib/supabase/user";
import { createPrivilegedSupabaseClient } from "@/lib/supabase/admin";
import { decryptRefreshToken, fetchDriveAbout, getGoogleDriveConfig, isGoogleDriveSelectedAndEnabled, refreshDriveAccessToken } from "@/lib/google-drive/server";
import { GOOGLE_DRIVE_FILE_SCOPE } from "@/lib/google-drive/contracts.mjs";
import { consumeDriveRateLimit, driveRateLimitResponse } from "@/lib/google-drive/rate-limit";
import { isJsonRequest, isSameOriginMutation } from "@/lib/r2/route-security";

export const dynamic = "force-dynamic";

function reply(body: Record<string, unknown>, status = 200): Response {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store", Pragma: "no-cache", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" } });
}

export async function POST(request: Request): Promise<Response> {
  if (!isSameOriginMutation(request)) return reply({ error: "request-not-allowed" }, 403);
  if (!isJsonRequest(request)) return reply({ error: "invalid-request" }, 415);
  const user = await getAuthorizedUser();
  if (!user) return reply({ error: "invited-account-required" }, 401);
  if (!isGoogleDriveSelectedAndEnabled()) return reply({ error: "drive-storage-disabled" }, 503);
  const limit = driveRateLimitResponse(await consumeDriveRateLimit(user.id, "drive_picker_token"));
  if (limit) return limit;

  const supabase = createPrivilegedSupabaseClient();
  const config = getGoogleDriveConfig();
  if (!supabase || !config) return reply({ error: "drive-storage-unavailable" }, 503);
  try {
    const { data: connection, error } = await supabase.from("drive_connections")
      .select("drive_permission_id,granted_scope,refresh_token_ciphertext,refresh_token_nonce,refresh_token_tag")
      .eq("user_id", user.id).maybeSingle();
    if (error || !connection?.refresh_token_ciphertext || !connection.refresh_token_nonce || !connection.refresh_token_tag ||
        connection.granted_scope !== GOOGLE_DRIVE_FILE_SCOPE) return reply({ error: "drive-not-connected" }, 409);
    const accessToken = await refreshDriveAccessToken(config,
      decryptRefreshToken(connection, config.encryptionKey, config.previousEncryptionKey));
    const profile = await fetchDriveAbout(accessToken);
    if (profile.permissionId !== connection.drive_permission_id) return reply({ error: "drive-reauthorization-required" }, 409);
    // This short-lived drive.file token is sent only in a no-store response to construct Picker.
    // The encrypted refresh token and client secret stay on the server.
    return reply({ accessToken });
  } catch {
    return reply({ error: "drive-authorization-unavailable" }, 503);
  }
}
