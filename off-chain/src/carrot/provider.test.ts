import { KoiosProvider, YaciProvider } from "@meshsdk/core";
import { describe, expect, it, vi } from "vitest";

import {
  createCarrotProvider,
  fetchAllPages,
  resolveProviderConfig,
  withRetry,
} from "./provider.js";

describe("Carrot provider selection, backoff, and pagination (L3.6)", () => {
  it("selects YaciProvider when INDEXER_URL is set (Golden rule 3)", () => {
    const cfg = resolveProviderConfig({
      INDEXER_URL: "http://localhost:8080/api/v1/",
      YACI_ADMIN_URL: "http://localhost:10000",
      CARDANO_NETWORK: "preview",
    });
    expect(cfg).toEqual({
      kind: "yaci",
      url: "http://localhost:8080/api/v1/",
      adminUrl: "http://localhost:10000",
    });
    expect(createCarrotProvider(cfg)).toBeInstanceOf(YaciProvider);
  });

  it("falls back to public KoiosProvider when INDEXER_URL is blank (Golden rule 3)", () => {
    const preview = resolveProviderConfig({ INDEXER_URL: "", CARDANO_NETWORK: "preview" });
    expect(preview).toEqual({ kind: "koios", network: "preview", token: "" });
    const publicProvider = createCarrotProvider(preview);
    expect(publicProvider).toBeInstanceOf(KoiosProvider);
    // Public tier must NOT send an empty `Authorization: Bearer ` header
    const publicHeaders = (
      publicProvider as unknown as {
        _axiosInstance: { defaults: { headers: Record<string, unknown> } };
      }
    )._axiosInstance.defaults.headers;
    expect(publicHeaders.Authorization).toBeUndefined();

    const mainnet = resolveProviderConfig({ CARDANO_NETWORK: "mainnet" });
    expect(mainnet).toEqual({ kind: "koios", network: "api", token: "" });
  });

  it("wires KOIOS_API_KEY as Bearer Authorization header when provided (stripping accidental Bearer prefix)", () => {
    const cfg = resolveProviderConfig({
      INDEXER_URL: "",
      CARDANO_NETWORK: "preprod",
      KOIOS_API_KEY: "  Bearer eyJ.test.jwt  ",
    });
    expect(cfg).toEqual({ kind: "koios", network: "preprod", token: "eyJ.test.jwt" });

    const authed = createCarrotProvider(cfg);
    expect(authed).toBeInstanceOf(KoiosProvider);
    const headers = (
      authed as unknown as {
        _axiosInstance: { defaults: { headers: Record<string, unknown> } };
      }
    )._axiosInstance.defaults.headers;
    expect(headers.Authorization).toBe("Bearer eyJ.test.jwt");
  });

  it("retries with exponential backoff on HTTP 429 rate-limit errors", async () => {
    const delays: number[] = [];
    let calls = 0;
    const fn = vi.fn(async () => {
      calls += 1;
      if (calls < 3) {
        const err = new Error("Request failed with status code 429");
        throw err;
      }
      return "ok";
    });

    const result = await withRetry(fn, {
      maxAttempts: 4,
      baseDelayMs: 100,
      sleep: async (ms) => {
        delays.push(ms);
      },
    });

    expect(result).toBe("ok");
    expect(fn).toHaveBeenCalledTimes(3);
    expect(delays).toEqual([100, 200]);
  });

  it("paginates until a short page is returned", async () => {
    const pages = [
      [1, 2, 3],
      [4, 5, 6],
      [7],
    ];
    const all = await fetchAllPages(async (offset, limit) => {
      expect(limit).toBe(3);
      return pages[offset / limit] ?? [];
    }, 3);

    expect(all).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
});
