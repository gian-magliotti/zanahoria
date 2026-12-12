// L4.12 seam: until L3 ships createCarrotClient, the real chain fails loudly at boot.
import { describe, expect, it } from "vitest";
import { createRealClient, realClientOptions } from "../src/chain/real-client.js";

describe("real chain seam", () => {
  it("reads the provider from the .env seam", () => {
    expect(realClientOptions({ INDEXER_URL: " http://localhost:8080/api/v1 " }, "preprod")).toEqual({
      network: "preprod",
      indexerUrl: "http://localhost:8080/api/v1",
      providerUrl: null,
    });
  });

  it("without L3's createCarrotClient it explains what is missing", async () => {
    const offChain = (await import("zanahoria-off-chain")) as Record<string, unknown>;
    if (typeof offChain.createCarrotClient === "function") return; // L3.14 merged: covered by its own suite
    await expect(createRealClient(realClientOptions({ CHAIN_PROVIDER_URL: "https://x" }, "preprod"))).rejects.toThrow(/L3\.14/);
  });
});
