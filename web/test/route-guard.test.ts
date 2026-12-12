// Pages that need a session redirect to /login before rendering; the sign-in
// page sends you back where you were going.
import { describe, expect, it } from "vitest";
import { loginRedirect } from "@/lib/route-guard";

describe("route guard", () => {
  it.each(["/me/tickets", "/me/tickets/ab/3", "/organizer", "/organizer/new", "/organizer/ab", "/staff", "/staff/ab", "/admin"])(
    "%s without a session → /login?next=…",
    (path) => {
      expect(loginRedirect(path, "", false)).toBe(`/login?next=${encodeURIComponent(path)}`);
    },
  );

  it("keeps the query string in next", () => {
    expect(loginRedirect("/organizer/new", "?x=1", false)).toBe(`/login?next=${encodeURIComponent("/organizer/new?x=1")}`);
  });

  it.each(["/", "/events/ab", "/login", "/invite/abc", "/organizers", "/staffing"])("%s is public", (path) => {
    expect(loginRedirect(path, "", false)).toBeNull();
  });

  it("with a session nothing is redirected", () => {
    expect(loginRedirect("/organizer/new", "", true)).toBeNull();
  });
});
