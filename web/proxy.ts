// Runs before each protected page renders: no session cookie → sign-in page.
import { type NextRequest, NextResponse } from "next/server";
import { loginRedirect, SESSION_COOKIE } from "./lib/route-guard";

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const to = loginRedirect(pathname, search, request.cookies.has(SESSION_COOKIE));
  return to ? NextResponse.redirect(new URL(to, request.url)) : NextResponse.next();
}

export const config = {
  matcher: ["/me/:path*", "/organizer/:path*", "/staff/:path*", "/admin/:path*"],
};
