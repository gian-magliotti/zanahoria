// Which pages need a session. Used by proxy.ts (before rendering) so a signed-out
// visitor goes straight to the sign-in page. The API still checks every request.
const PROTECTED = ["/me", "/organizer", "/staff", "/admin"];

export const SESSION_COOKIE = "carrot_session";

export function loginRedirect(pathname: string, search: string, hasSession: boolean): string | null {
  if (hasSession) return null;
  const needsLogin = PROTECTED.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  return needsLogin ? `/login?next=${encodeURIComponent(pathname + search)}` : null;
}
