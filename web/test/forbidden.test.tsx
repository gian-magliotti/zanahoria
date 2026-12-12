// Pages a signed-in user has no permission for show one clear 403 page.
import { cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Forbidden } from "@/components/forbidden";
import { ApiError } from "@/lib/api";
import { useLoad } from "@/lib/hooks";

afterEach(cleanup);

describe("Forbidden", () => {
  it("says it is a 403, why, and offers a way out", () => {
    render(<Forbidden why="Only the organizer can manage this event." href="/organizer" back="My events" />);
    expect(screen.getByText("403")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 })).toBeTruthy();
    expect(screen.getByText("Only the organizer can manage this event.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "My events" }).getAttribute("href")).toBe("/organizer");
  });
});

describe("useLoad", () => {
  it("exposes the API status, so a page can tell a 403 from an outage", async () => {
    const { result } = renderHook(() => useLoad(() => Promise.reject(new ApiError(403, "nope")), []));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.status).toBe(403);
    expect(result.current.error).toBeTruthy();
  });
});
