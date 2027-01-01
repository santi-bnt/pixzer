import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createPrivilegedSupabaseClient } from "@/lib/supabase/admin";
import { getAuthorizedUser } from "@/lib/supabase/user";
import { decryptRefreshToken, driveApiRequest, getGoogleDriveConfig, refreshDriveAccessToken } from "@/lib/google-drive/server";
import { isOwnedDriveGameMetadata, isOwnedDriveImportMetadata } from "@/lib/google-drive/contracts.mjs";
import { isImportedDriveObjectKey } from "@/lib/google-drive/import.mjs";
import { readDriveByteRange } from "@/lib/google-drive/partial-download.mjs";
import { consumeDriveRateLimit, driveRateLimitResponse } from "@/lib/google-drive/rate-limit";
import { isJsonRequest, isSameOriginMutation } from "@/lib/r2/route-security";
import { isValidUploadId } from "@/lib/r2/upload-validation.mjs";
import { identifyStoredRom, matchesLegacyConcatenatedPublisherTitle, preferredStoredRomTitle, shouldReplaceFilenameTitle } from "@/lib/games/identify-stored-rom.mjs";
import { hasIgdbConfig, searchIgdbCovers } from "@/lib/igdb/server";
import { matchCommercialGame } from "@/lib/games/match-commercial-game.mjs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const reply = (value: Record<string, unknown>, status = 200) => NextResponse.json(value, {
  status,
  headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" },
});

export async function POST(request: Request, context: { params: Promise<{ gameId: string }> }): Promise<Response> {
  if (!isSameOriginMutation(request)) return reply({ error: "request-not-allowed" }, 403);
  if (!isJsonRequest(request)) return reply({ error: "invalid-request" }, 415);
  const user = await getAuthorizedUser();
  if (!user) return reply({ error: "invited-account-required" }, 401);
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return reply({ error: "invalid-request" }, 400);
  const acceptSuggestedTitle = (body as Record<string, unknown>).acceptSuggestedTitle === true;
  const { gameId } = await context.params;
  if (!isValidUploadId(gameId)) return reply({ error: "game-not-found" }, 404);
  if (process.env.PIXZER_GOOGLE_DRIVE_ENABLED !== "true") return reply({ error: "drive-storage-disabled" }, 503);

  const limited = driveRateLimitResponse(await consumeDriveRateLimit(user.id, "drive_download"));
  if (limited) return limited;
  const [client, admin, config] = [await createClient(), createPrivilegedSupabaseClient(), getGoogleDriveConfig()];
  if (!admin || !config) return reply({ error: "drive-storage-unavailable" }, 503);
  try {
    const { data: game, error: gameError } = await client.from("games")
      .select("id,user_id,title,file_name,console,size_bytes,storage_provider,provider_file_id,provider_account_id,provider_checksum,cover_provider,cover_image_id,game_metadata,object_key")
      .eq("id", gameId).eq("user_id", user.id).maybeSingle();
    if (gameError || !game || game.storage_provider !== "google_drive" ||
        typeof game.provider_file_id !== "string" || typeof game.provider_account_id !== "string" ||
        typeof game.provider_checksum !== "string" ||
        !["gb", "gbc", "gba", "nds", "n64"].includes(game.console)) return reply({ error: "game-not-found" }, 404);

    const size = Number(game.size_bytes);
    if (!Number.isSafeInteger(size) || size < 0x200) return reply({ error: "invalid-game-size" }, 409);
    const { data: connection, error: connectionError } = await admin.from("drive_connections")
      .select("drive_permission_id,refresh_token_ciphertext,refresh_token_nonce,refresh_token_tag")
      .eq("user_id", user.id).maybeSingle();
    if (connectionError || !connection?.refresh_token_ciphertext || !connection.refresh_token_nonce ||
        !connection.refresh_token_tag || connection.drive_permission_id !== game.provider_account_id) {
      return reply({ error: "drive-not-connected" }, 409);
    }
    const accessToken = await refreshDriveAccessToken(config,
      decryptRefreshToken(connection, config.encryptionKey, config.previousEncryptionKey));
    const metadataUrl = new URL(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(game.provider_file_id)}`);
    metadataUrl.searchParams.set("fields", "id,name,size,md5Checksum,trashed,appProperties,owners(permissionId),capabilities(canDownload)");
    const metadataResponse = await driveApiRequest(accessToken, metadataUrl.toString());
    const providerMetadata: unknown = await metadataResponse.json().catch(() => null);
    const expectedDriveFile = {
      sizeBytes: size, fileName: game.file_name, gameId, permissionId: game.provider_account_id,
      fileId: game.provider_file_id, providerChecksum: game.provider_checksum, requireCanDownload: true,
    };
    const imported = isImportedDriveObjectKey(game.object_key, user.id, game.provider_file_id);
    const metadataMatches = imported
      ? isOwnedDriveImportMetadata(providerMetadata, expectedDriveFile)
      : isOwnedDriveGameMetadata(providerMetadata, expectedDriveFile);
    if (!metadataResponse.ok || !metadataMatches) return reply({ error: "drive-file-not-confirmed" }, 409);

    const header = await readDriveByteRange(fetch, accessToken, game.provider_file_id, 0, 0x1ff, size);
    let banner: Uint8Array | null = null;
    if (game.console === "nds") {
      const offset = new DataView(header.buffer, header.byteOffset, header.byteLength).getUint32(0x68, true);
      if (offset >= 0x200 && offset + 0x840 <= size) {
        const length = Math.min(0xa40, size - offset);
        banner = await readDriveByteRange(fetch, accessToken, game.provider_file_id, offset, offset + length - 1, size)
          .catch(() => null); // The header still identifies the game if its banner is missing or inaccessible.
      }
    }
    // Ensure the provider object was not replaced between the metadata check and
    // the partial reads. The small ranges are never presented as a full-file hash.
    const finalMetadataResponse = await driveApiRequest(accessToken, metadataUrl.toString());
    const finalProviderMetadata: unknown = await finalMetadataResponse.json().catch(() => null);
    const finalMetadataMatches = imported
      ? isOwnedDriveImportMetadata(finalProviderMetadata, expectedDriveFile)
      : isOwnedDriveGameMetadata(finalProviderMetadata, expectedDriveFile);
    if (!finalMetadataResponse.ok || !finalMetadataMatches) return reply({ error: "drive-file-changed-during-identification" }, 409);

    const parsed = identifyStoredRom(header, game.console, banner);
    if (!parsed) return reply({ error: "unsupported-rom-header" }, 422);
    const suggestedTitle = preferredStoredRomTitle(parsed);
    if (!suggestedTitle && !parsed.icon) return reply({ error: "rom-metadata-unavailable" }, 422);
    const mayReplaceTitle = Boolean(suggestedTitle && shouldReplaceFilenameTitle(game.title, game.file_name));
    const legacyTitleNeedsConfirmation = Boolean(suggestedTitle && game.console === "nds" && !mayReplaceTitle &&
      matchesLegacyConcatenatedPublisherTitle(game.title, game.game_metadata, parsed));
    const update: Record<string, unknown> = { game_metadata: parsed };
    if (mayReplaceTitle) update.title = suggestedTitle;
    if (!game.cover_image_id && !game.cover_provider && parsed.icon) update.cover_provider = "nds-rom-icon";

    // An unambiguous exact platform/title match is safe to offer automatically.
    // Otherwise retain the internal DS icon or console fallback; no random cover.
    let proposedTitle = suggestedTitle;
    let commercialMatch: Awaited<ReturnType<typeof searchIgdbCovers>>[number] | null = null;
    if ((mayReplaceTitle || legacyTitleNeedsConfirmation) && suggestedTitle && hasIgdbConfig()) {
      try {
        const covers = await searchIgdbCovers(suggestedTitle, game.console);
        commercialMatch = matchCommercialGame(parsed, game.console, covers);
        if (commercialMatch) {
          // Only replace the filename-derived title with an exact platform and
          // region match. User-edited titles are never changed by Identify.
          update.game_metadata = { ...parsed, commercialTitle: commercialMatch.title, metadataProvider: "igdb" };
          proposedTitle = commercialMatch.title;
          if (mayReplaceTitle) update.title = commercialMatch.title;
          if (!game.cover_image_id) {
            update.cover_provider = "igdb";
            update.cover_image_id = commercialMatch.id;
          }
        }
      } catch { /* Identification is usable even if IGDB cannot be reached. */ }
    }

    if (legacyTitleNeedsConfirmation && !acceptSuggestedTitle && proposedTitle) {
      update.game_metadata = {
        ...(update.game_metadata as Record<string, unknown>),
        legacyTitleProposal: { previousTitle: game.title, suggestedTitle: proposedTitle },
      };
    } else if (legacyTitleNeedsConfirmation && acceptSuggestedTitle && proposedTitle) {
      update.title = proposedTitle;
    }

    let query = admin.from("games").update(update).eq("id", gameId).eq("user_id", user.id).select("id,title");
    if (mayReplaceTitle || legacyTitleNeedsConfirmation) query = query.eq("title", game.title); // Do not overwrite concurrent manual edits.
    const { data: saved, error: saveError } = await query.maybeSingle();
    if (saveError || !saved) return reply({ error: "game-information-changed-retry" }, 409);
    return reply({ identified: true, title: saved.title, suggestedTitle: proposedTitle,
      titleUpdated: mayReplaceTitle || (legacyTitleNeedsConfirmation && acceptSuggestedTitle),
      titleNeedsConfirmation: legacyTitleNeedsConfirmation && !acceptSuggestedTitle,
      iconAvailable: Boolean(parsed.icon), coverFound: Boolean(game.cover_image_id || update.cover_image_id) });
  } catch {
    return reply({ error: "game-identification-unavailable" }, 503);
  }
}
