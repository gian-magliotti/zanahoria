// Regression: when the API is down, Next's proxy answers with plain text/HTML
// ("Internal Server Error"), and the UI showed "JSON.parse: unexpected character".
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, http } from "../lib/api";

const reply = (status: number, body: string, type = "text/plain") =>
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(body, { status, headers: { "content-type": type } }));

describe("API client errors", () => {
  afterEach(() => vi.restoreAllMocks());

  it("a non-JSON error (API down) becomes a readable ApiError", async () => {
    reply(500, "Internal Server Error");
    const err = await http.events().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(500);
    expect((err as Error).message).toMatch(/can't reach the Carrot API/i);
  });

  it("a JSON error keeps the API message", async () => {
    reply(409, JSON.stringify({ statusCode: 409, error: "Conflict", message: "already used" }), "application/json");
    const err = (await http.events().catch((e: unknown) => e)) as ApiError;
    expect(err.message).toBe("already used");
  });
});
