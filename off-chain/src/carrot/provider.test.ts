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
    expect(createCarrotProvider(preview)).toBeInstanceOf(KoiosProvider);

    const mainnet = resolveProviderConfig({ CARDANO_NETWORK: "mainnet" });
    expect(mainnet).toEqual({ kind: "koios", network: "api", token: "" });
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
