// Regression: when the API is down, Next's proxy answers with plain text/HTML
// ("Internal Server Error"), and the UI showed "JSON.parse: unexpected character".
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, http, registerNewEvent } from "../lib/api";

const reply = (status: number, body: string, type = "text/plain") =>
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(body, { status, headers: { "content-type": type } }));

describe("API client errors", () => {
  afterEach(() => vi.restoreAllMocks());

  it("a non-JSON error (API down) becomes a readable ApiError", async () => {
    reply(500, "Internal Server Error");
    const err = await http.events().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(500);
    expect((err as Error).message).toMatch(/can't reach Carrot/i);
  });

  it("a JSON error keeps the API message", async () => {
    reply(409, JSON.stringify({ statusCode: 409, error: "Conflict", message: "already used" }), "application/json");
    const err = (await http.events().catch((e: unknown) => e)) as ApiError;
    expect(err.message).toBe("already used");
  });
});

describe("saving a new event", () => {
  const body = { eventPolicy: "ab".repeat(28), name: "Wild Crumb" };
  const answers = (...statuses: number[]) =>
    statuses.reduce(
      (f, status) => f.mockResolvedValueOnce(Response.json({ statusCode: status, message: "the event does not exist on-chain (yet)" }, { status })),
      vi.spyOn(globalThis, "fetch"),
    );
  afterEach(() => vi.restoreAllMocks());

  it("keeps trying while the API doesn't see it on chain or its provider fails", async () => {
    const calls = answers(422, 503, 201);
    await registerNewEvent(body, 5, 1);
    expect(calls).toHaveBeenCalledTimes(3);
  });

  it("is done when an earlier try already saved it", async () => {
    const calls = answers(409);
    await registerNewEvent(body, 5, 1);
    expect(calls).toHaveBeenCalledTimes(1);
  });

  it("gives up after the last try, and at once on any other error", async () => {
    answers(422, 422);
    await expect(registerNewEvent(body, 2, 1)).rejects.toMatchObject({ status: 422 });
    const calls = answers(403);
    calls.mockClear();
    await expect(registerNewEvent(body, 5, 1)).rejects.toMatchObject({ status: 403 });
    expect(calls).toHaveBeenCalledTimes(1);
  });
});
