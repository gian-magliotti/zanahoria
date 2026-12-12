// L4.12 seam: real CarrotClient wiring (Yaci / Blockfrost / Koios + deployment file).
import { describe, expect, it } from "vitest";
import { createRealClient, realClientOptions } from "../src/chain/real-client.js";

describe("real chain seam", () => {
  it("reads the provider from the .env seam (Yaci, Blockfrost, Koios + optional KOIOS_API_KEY)", () => {
    expect(realClientOptions({ INDEXER_URL: " http://localhost:8080/api/v1 " }, "preprod")).toEqual({
      network: "preprod",
      indexerUrl: "http://localhost:8080/api/v1",
      providerUrl: null,
      koiosApiKey: null,
      deploymentPath: "../off-chain/carrot.deployment.json",
    });

    expect(
      realClientOptions(
        { KOIOS_API_KEY: " my-koios-jwt ", CARROT_DEPLOYMENT_FILE: "/tmp/deploy.json" },
        "preview",
      ),
    ).toEqual({
      network: "preview",
      indexerUrl: null,
      providerUrl: null,
      koiosApiKey: "my-koios-jwt",
      deploymentPath: "/tmp/deploy.json",
    });
  });

  it("explains clearly when carrot.deployment.json is missing", async () => {
    await expect(
      createRealClient(
        realClientOptions(
          { CARROT_DEPLOYMENT_FILE: "/nonexistent/carrot.deployment.json" },
          "preprod",
        ),
      ),
    ).rejects.toThrow(/carrot\.deployment\.json/);
  });
});
