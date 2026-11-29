import { NextResponse } from "next/server";
import { getAuthorizedUser } from "@/lib/supabase/user";
import { createPrivilegedSupabaseClient } from "@/lib/supabase/admin";
import { isJsonRequest, isSameOriginMutation } from "@/lib/r2/route-security";
import { isValidUploadId } from "@/lib/r2/upload-validation.mjs";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request, context: { params: Promise<{ gameId: string }> }): Promise<Response> {
  if (!isSameOriginMutation(request)) return NextResponse.json({ error: "request-not-allowed" }, { status: 403 });
  if (!isJsonRequest(request)) return NextResponse.json({ error: "invalid-request" }, { status: 415 });
  const user = await getAuthorizedUser();
  if (!user) return NextResponse.json({ error: "invited-account-required" }, { status: 401 });
  const { gameId } = await context.params;
  if (!isValidUploadId(gameId)) return NextResponse.json({ error: "game-not-found" }, { status: 404 });
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "invalid-request" }, { status: 400 });
  const title = (body as Record<string, unknown>).title;
  if (typeof title !== "string" || title.trim().length < 1 || title.trim().length > 160 || /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(title)) {
    return NextResponse.json({ error: "invalid-title" }, { status: 400 });
  }
  const supabase = createPrivilegedSupabaseClient();
  if (!supabase) return NextResponse.json({ error: "library-unavailable" }, { status: 503 });
  const record = body as Record<string, unknown>;
  const update: Record<string, string> = { title: title.normalize("NFC").trim() };
  if (record.coverImageId !== undefined) {
    if (record.coverProvider !== "igdb" || typeof record.coverImageId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(record.coverImageId)) {
      return NextResponse.json({ error: "invalid-cover" }, { status: 400 });
    }
    update.cover_provider = "igdb";
    update.cover_image_id = record.coverImageId;
  }
  const { data, error } = await supabase.from("games").update(update)
    .eq("id", gameId).eq("user_id", user.id).select("id,title").maybeSingle();
  if (error || !data) return NextResponse.json({ error: "game-not-found" }, { status: 404 });
  return NextResponse.json({ updated: true, title: data.title }, { headers: { "Cache-Control": "private, no-store" } });
}
