import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { updateSupabaseSession } from "@/lib/supabase/proxy";
import { hasSupabaseConfig } from "@/lib/env";
import { extractTenantSubdomain } from "@/lib/tenant/subdomain";

const PROTECTED_PREFIXES = ["/dashboard", "/profile", "/w/"];

export async function proxy(request: NextRequest) {
  const { response, isAuthenticated } = await updateSupabaseSession(request);
  const { pathname } = request.nextUrl;
  const subdomain = extractTenantSubdomain(request.headers.get("host"));

  const isPrefetch =
    request.headers.get("next-router-prefetch") === "1" ||
    request.headers.get("purpose") === "prefetch";

  const isSubdomainAppRoute =
    Boolean(subdomain) &&
    !pathname.startsWith("/w/") &&
    !pathname.startsWith("/order/") &&
    !pathname.startsWith("/api/") &&
    !pathname.startsWith("/login") &&
    !pathname.startsWith("/signup") &&
    !pathname.startsWith("/auth");

  const effectivePathname = isSubdomainAppRoute
    ? `/w/${subdomain}${pathname === "/" ? "" : pathname}`
    : pathname;

  if (
    !isPrefetch &&
    !pathname.startsWith("/api/") &&
    hasSupabaseConfig() &&
    !isAuthenticated &&
    PROTECTED_PREFIXES.some((prefix) => effectivePathname.startsWith(prefix))
  ) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", effectivePathname);
    const redirectRes = NextResponse.redirect(loginUrl);
    response.cookies.getAll().forEach((cookie) => {
      redirectRes.cookies.set(cookie);
    });
    return redirectRes;
  }

  if (isSubdomainAppRoute && subdomain) {
    const rewriteUrl = request.nextUrl.clone();
    rewriteUrl.pathname = effectivePathname;
    const rewriteRes = NextResponse.rewrite(rewriteUrl);
    response.cookies.getAll().forEach((cookie) => {
      rewriteRes.cookies.set(cookie);
    });
    return rewriteRes;
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
