import { NextResponse } from "next/server";
import { getAuthorizedUser } from "@/lib/supabase/user";
import { createPrivilegedSupabaseClient } from "@/lib/supabase/admin";
import { decryptRefreshToken, driveApiRequest, fetchDriveAbout, getGoogleDriveConfig, isGoogleDriveSelectedAndEnabled, refreshDriveAccessToken } from "@/lib/google-drive/server";
import { GOOGLE_DRIVE_FILE_SCOPE } from "@/lib/google-drive/contracts.mjs";
import { isOwnedDriveImportMetadata } from "@/lib/google-drive/contracts.mjs";
import { readDriveByteRange } from "@/lib/google-drive/partial-download.mjs";
import { consumeDriveRateLimit, driveRateLimitResponse } from "@/lib/google-drive/rate-limit";
import { isJsonRequest, isSameOriginMutation } from "@/lib/r2/route-security";
import { identifyStoredRom, preferredStoredRomTitle } from "@/lib/games/identify-stored-rom.mjs";
import { isRecognizedRomHeader, validateDriveImportMetadata } from "@/lib/google-drive/import.mjs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

const MAX_PICKED_FILES = 20;
const reply = (body: Record<string, unknown>, status = 200): Response => NextResponse.json(body, {
  status,
  headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" },
});

type ImportStatus = "imported" | "already-in-library" | "duplicate-content" | "unsupported-file" | "file-unavailable" | "quota-exceeded";

async function importOne(fileId: string, userId: string, permissionId: string, accessToken: string,
  supabase: NonNullable<ReturnType<typeof createPrivilegedSupabaseClient>>): Promise<ImportStatus> {
  const metadataUrl = new URL(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`);
  metadataUrl.searchParams.set("fields", "id,name,size,md5Checksum,mimeType,trashed,owners(permissionId),capabilities(canDownload)");
  metadataUrl.searchParams.set("supportsAllDrives", "true");
  const metadataResponse = await driveApiRequest(accessToken, metadataUrl.toString());
  if (!metadataResponse.ok) return "file-unavailable";
  const metadata: unknown = await metadataResponse.json().catch(() => null);
  const file = validateDriveImportMetadata(metadata, permissionId);
  if (!file || file.id !== fileId) return "unsupported-file";
  const expected = { fileId: file.id, fileName: file.fileName, sizeBytes: file.sizeBytes,
    permissionId, providerChecksum: file.md5Checksum };
  if (!isOwnedDriveImportMetadata(metadata, expected)) return "file-unavailable";

  const headerEnd = Math.min(file.sizeBytes - 1, 0x1ff);
  let header: Uint8Array;
  try { header = await readDriveByteRange(fetch, accessToken, file.id, 0, headerEnd, file.sizeBytes); }
  catch { return "file-unavailable"; }
  if (!isRecognizedRomHeader(header, file.console)) return "unsupported-file";

  let banner: Uint8Array | null = null;
  if (file.console === "nds" && header.byteLength >= 0x200) {
    const bannerOffset = new DataView(header.buffer, header.byteOffset, header.byteLength).getUint32(0x68, true);
    if (bannerOffset >= 0x200 && bannerOffset + 0x840 <= file.sizeBytes) {
      const bannerLength = Math.min(0xa40, file.sizeBytes - bannerOffset);
      banner = await readDriveByteRange(fetch, accessToken, file.id, bannerOffset, bannerOffset + bannerLength - 1, file.sizeBytes).catch(() => null);
    }
  }
  const parsed = identifyStoredRom(header, file.console, banner);
  if (!parsed) return "unsupported-file";
  const title = preferredStoredRomTitle(parsed) ?? file.title;

  const recheckResponse = await driveApiRequest(accessToken, metadataUrl.toString());
  const rechecked: unknown = await recheckResponse.json().catch(() => null);
  if (!recheckResponse.ok || !isOwnedDriveImportMetadata(rechecked, expected)) return "file-unavailable";

  const { data, error } = await supabase.rpc("register_imported_drive_game", {
    p_user_id: userId,
    p_drive_file_id: file.id,
    p_drive_permission_id: permissionId,
    p_file_name: file.fileName,
    p_title: title,
    p_console: file.console,
    p_size_bytes: file.sizeBytes,
    p_md5_checksum: file.md5Checksum,
    p_game_metadata: parsed,
  });
  if (error) return error.code === "23514" ? "quota-exceeded" : "file-unavailable";
  const result = Array.isArray(data) ? data[0] : data;
  if (!result || typeof result !== "object" || Array.isArray(result)) return "file-unavailable";
  const status = (result as Record<string, unknown>).registration_status;
  if (status === "imported") return "imported";
  if (status === "already_in_library") return "already-in-library";
  if (status === "duplicate_content") return "duplicate-content";
  return "file-unavailable";
}

export async function POST(request: Request): Promise<Response> {
  if (!isSameOriginMutation(request)) return reply({ error: "request-not-allowed" }, 403);
  if (!isJsonRequest(request)) return reply({ error: "invalid-request" }, 415);
  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (contentLength > 8192) return reply({ error: "selection-too-large" }, 413);
  const user = await getAuthorizedUser();
  if (!user) return reply({ error: "invited-account-required" }, 401);
  if (!isGoogleDriveSelectedAndEnabled()) return reply({ error: "drive-storage-disabled" }, 503);
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return reply({ error: "invalid-request" }, 400);
  const fileIds = (body as Record<string, unknown>).fileIds;
  if (!Array.isArray(fileIds) || fileIds.length < 1 || fileIds.length > MAX_PICKED_FILES ||
      fileIds.some((id) => typeof id !== "string" || !/^[A-Za-z0-9_-]{1,256}$/.test(id))) {
    return reply({ error: "invalid-selection" }, 400);
  }
  const uniqueIds = [...new Set(fileIds as string[])];
  const limit = driveRateLimitResponse(await consumeDriveRateLimit(user.id, "drive_import"));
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

    const results: ImportStatus[] = [];
    for (let start = 0; start < uniqueIds.length; start += 3) {
      const batch = uniqueIds.slice(start, start + 3);
      results.push(...await Promise.all(batch.map((id) => importOne(id, user.id, connection.drive_permission_id, accessToken, supabase))));
    }
    return reply({ results });
  } catch {
    return reply({ error: "drive-import-unavailable" }, 503);
  }
}
