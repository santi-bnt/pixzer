import { NextResponse } from "next/server";
import { getAuthorizedUser } from "@/lib/supabase/user";
import { createClient } from "@/lib/supabase/server";
import { createPrivilegedSupabaseClient } from "@/lib/supabase/admin";
import { decryptRefreshToken, driveApiRequest, getGoogleDriveConfig, refreshDriveAccessToken } from "@/lib/google-drive/server";
import { isOwnedDriveGameMetadata } from "@/lib/google-drive/contracts.mjs";
import { isImportedDriveObjectKey } from "@/lib/google-drive/import.mjs";
import { driveRateLimitResponse, consumeDriveRateLimit } from "@/lib/google-drive/rate-limit";
import { isJsonRequest, isSameOriginMutation } from "@/lib/r2/route-security";
import { isValidUploadId } from "@/lib/r2/upload-validation.mjs";

export const dynamic = "force-dynamic";

function safeName(base: string, current: string): string | null {
  const dot = current.lastIndexOf(".");
  if (dot <= 0) return null;
  const extension = current.slice(dot);
  const clean = base.normalize("NFC").trim().replace(/[\\/\u0000-\u001f\u007f-\u009f]/g, "-");
  const result = `${clean.slice(0, 255 - extension.length)}${extension}`;
  return clean.length > 0 && result.length <= 255 ? result : null;
}

export async function POST(request: Request, context: { params: Promise<{ gameId: string }> }): Promise<Response> {
  if (!isSameOriginMutation(request) || !isJsonRequest(request)) return NextResponse.json({ error: "request-not-allowed" }, { status: 403 });
  const user = await getAuthorizedUser();
  if (!user) return NextResponse.json({ error: "invited-account-required" }, { status: 401 });
  if (process.env.PIXZER_GOOGLE_DRIVE_ENABLED !== "true") return NextResponse.json({ error: "drive-storage-disabled" }, { status: 503 });
  const rateLimit = await consumeDriveRateLimit(user.id, "drive_delete");
  const limited = driveRateLimitResponse(rateLimit);
  if (limited) return limited;
  const { gameId } = await context.params;
  if (!isValidUploadId(gameId)) return NextResponse.json({ error: "game-not-found" }, { status: 404 });
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body) || typeof (body as Record<string, unknown>).baseName !== "string") {
    return NextResponse.json({ error: "invalid-request" }, { status: 400 });
  }
  const baseName = ((body as Record<string, unknown>).baseName as string).trim();
  if (!baseName || baseName.length > 200 || /[\u0000-\u001f\u007f-\u009f]/.test(baseName)) return NextResponse.json({ error: "invalid-name" }, { status: 400 });
  const [supabase, admin, config] = [await createClient(), createPrivilegedSupabaseClient(), getGoogleDriveConfig()];
  if (!admin || !config) return NextResponse.json({ error: "drive-storage-unavailable" }, { status: 503 });
  try {
    const { data: game, error } = await supabase.from("games")
      .select("id,user_id,file_name,title,storage_provider,provider_file_id,provider_account_id,provider_checksum,size_bytes,object_key")
      .eq("id", gameId).eq("user_id", user.id).maybeSingle();
    if (error || !game || game.storage_provider !== "google_drive" || !game.provider_file_id || !game.provider_account_id || !game.provider_checksum) {
      return NextResponse.json({ error: "game-not-found" }, { status: 404 });
    }
    if (isImportedDriveObjectKey(game.object_key, user.id, game.provider_file_id)) {
      return NextResponse.json({ error: "imported-drive-file-cannot-be-renamed" }, { status: 409 });
    }
    const nextName = safeName(baseName, game.file_name);
    if (!nextName) return NextResponse.json({ error: "invalid-name" }, { status: 400 });
    if (nextName === game.file_name) return NextResponse.json({ renamed: true, fileName: game.file_name });
    const { data: connection, error: connectionError } = await admin.from("drive_connections")
      .select("drive_permission_id,refresh_token_ciphertext,refresh_token_nonce,refresh_token_tag")
      .eq("user_id", user.id).maybeSingle();
    if (connectionError || !connection?.refresh_token_ciphertext || !connection.refresh_token_nonce || !connection.refresh_token_tag || connection.drive_permission_id !== game.provider_account_id) {
      return NextResponse.json({ error: "drive-not-connected" }, { status: 409 });
    }
    const token = await refreshDriveAccessToken(config, decryptRefreshToken(connection, config.encryptionKey, config.previousEncryptionKey));
    const url = new URL(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(game.provider_file_id)}`);
    url.searchParams.set("fields", "id,name,size,md5Checksum,appProperties,trashed,owners(permissionId)");
    const beforeResponse = await driveApiRequest(token, url.toString());
    const before: unknown = await beforeResponse.json().catch(() => null);
    const expected = { sizeBytes: Number(game.size_bytes), fileName: game.file_name, gameId, permissionId: game.provider_account_id, fileId: game.provider_file_id, providerChecksum: game.provider_checksum };
    if (!beforeResponse.ok || !isOwnedDriveGameMetadata(before, expected)) return NextResponse.json({ error: "drive-file-not-confirmed" }, { status: 409 });

    const renameResponse = await driveApiRequest(token, url.toString(), { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: nextName }) });
    const renamed: unknown = await renameResponse.json().catch(() => null);
    const renamedExpected = { ...expected, fileName: nextName };
    if (!renameResponse.ok || !isOwnedDriveGameMetadata(renamed, renamedExpected)) return NextResponse.json({ error: "drive-rename-unconfirmed" }, { status: 502 });

    const { data: updated, error: updateError } = await admin.from("games").update({ file_name: nextName })
      .eq("id", gameId).eq("user_id", user.id).eq("provider_file_id", game.provider_file_id).select("id").maybeSingle();
    if (updateError || !updated) {
      const rollback = await driveApiRequest(token, url.toString(), { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: game.file_name }) });
      const rollbackFile: unknown = await rollback.json().catch(() => null);
      if (!rollback.ok || !isOwnedDriveGameMetadata(rollbackFile, expected)) {
        return NextResponse.json({ error: "drive-rename-needs-reconciliation" }, { status: 503 });
      }
      return NextResponse.json({ error: "library-rename-failed" }, { status: 503 });
    }
    return NextResponse.json({ renamed: true, fileName: nextName }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "drive-rename-unavailable" }, { status: 503 });
  }
}
