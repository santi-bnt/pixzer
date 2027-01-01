import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getCanonicalLocalOrigin } from "@/lib/supabase/local-origin.mjs";
import { getPreviewCanonicalUrl } from "@/lib/supabase/site-origin.mjs";
import { getSupabasePublicConfig } from "@/lib/supabase/config";

/** Refresh the cookie session before rendering; page authorization still verifies claims itself. */
export async function proxy(request: NextRequest) {
  const previewCanonicalUrl = getPreviewCanonicalUrl(
    request.nextUrl.toString(),
    process.env,
  );
  if (previewCanonicalUrl) {
    return NextResponse.redirect(previewCanonicalUrl);
  }

  const canonicalLocalOrigin = getCanonicalLocalOrigin(
    request.nextUrl,
    process.env.NEXT_PUBLIC_SITE_URL,
    process.env.NODE_ENV,
  );
  if (canonicalLocalOrigin) {
    const canonicalUrl = new URL(
      `${request.nextUrl.pathname}${request.nextUrl.search}`,
      canonicalLocalOrigin,
    );
    return NextResponse.redirect(canonicalUrl);
  }

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-pocketarcade-pathname", request.nextUrl.pathname);
  const next = () =>
    NextResponse.next({ request: { headers: requestHeaders } });
  const config = getSupabasePublicConfig();
  if (!config) return next();

  let response = next();
  const supabase = createServerClient(config.url, config.publishableKey, {
    auth: { flowType: "pkce" },
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, cacheHeaders) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value),
        );
        response = next();
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
        Object.entries(cacheHeaders ?? {}).forEach(([name, value]) => {
          response.headers.set(name, value);
        });
      },
    },
  });

  await supabase.auth.getClaims();
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|sw\\.js|offline\\.html|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
