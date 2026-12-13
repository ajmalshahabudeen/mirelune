import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getSessionCookie } from "@workspace/auth/cookies";

const PUBLIC_PATHS = new Set([
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
]);

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname.startsWith("/api/auth") || pathname === "/api/health") {
    return NextResponse.next();
  }

  const sessionCookie = getSessionCookie(request);

  if (pathname.startsWith("/api/backend")) {
    if (!sessionCookie) {
      return NextResponse.json(
        { ok: false, error: "Authentication required" },
        { status: 401 },
      );
    }
    return NextResponse.next();
  }

  if (pathname.startsWith("/api/admin")) {
    if (!sessionCookie) {
      return NextResponse.json(
        { ok: false, error: "Administrator authentication required" },
        { status: 401 },
      );
    }
    return NextResponse.next();
  }

  if (pathname === "/") {
    const target = sessionCookie ? "/dashboard" : "/login";
    return NextResponse.redirect(new URL(target, request.url));
  }

  if (pathname.startsWith("/dashboard")) {
    if (!sessionCookie) {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("next", pathname);
      return NextResponse.redirect(loginUrl);
    }
    return NextResponse.next();
  }

  if (PUBLIC_PATHS.has(pathname)) {
    return NextResponse.next();
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|api/backend/api/tracks/upload|.*\\.(?:png|jpg|jpeg|svg|ico|webp|css|js)$).*)",
  ],
};
