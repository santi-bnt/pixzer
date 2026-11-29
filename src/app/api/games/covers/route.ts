import { NextResponse } from "next/server";
import { getAuthorizedUser } from "@/lib/supabase/user";
import { hasIgdbConfig, searchIgdbCovers } from "@/lib/igdb/server";
import { isJsonRequest, isSameOriginMutation } from "@/lib/r2/route-security";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  if (!isSameOriginMutation(request) || !isJsonRequest(request)) return NextResponse.json({ error: "request-not-allowed" }, { status: 403 });
  if (!await getAuthorizedUser()) return NextResponse.json({ error: "invited-account-required" }, { status: 401 });
  if (!hasIgdbConfig()) return NextResponse.json({ error: "cover-search-unavailable" }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "invalid-request" }, { status: 400 });
  const { title, console: consoleType } = body as Record<string, unknown>;
  if (typeof title !== "string" || title.trim().length < 2 || title.length > 160 ||
      typeof consoleType !== "string" || !["gb", "gbc", "gba", "nds", "n64"].includes(consoleType)) {
    return NextResponse.json({ error: "invalid-request" }, { status: 400 });
  }
  try {
    const covers = await searchIgdbCovers(title.trim(), consoleType as "gb" | "gbc" | "gba" | "nds" | "n64");
    return NextResponse.json({ covers }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "cover-search-unavailable" }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
  }
}
