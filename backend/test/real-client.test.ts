// L4.12 seam: real CarrotClient wiring (Yaci / Blockfrost / Koios + deployment file + GET /chain/deployment).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { saveCarrotDeployment } from "zanahoria-off-chain/node";
import { ChainController } from "../src/chain/chain.controller.js";
import { createRealClient, realClientOptions } from "../src/chain/real-client.js";
import { loadConfig } from "../src/config.js";
import { makeApp } from "./helpers.js";

describe("real chain seam", () => {
  it("reads the provider from the .env seam (Yaci, Blockfrost, Koios + optional KOIOS_API_KEY)", () => {
    expect(realClientOptions({ INDEXER_URL: " http://localhost:8080/api/v1 " }, "preprod")).toEqual({
      network: "preprod",
      indexerUrl: "http://localhost:8080/api/v1",
      providerUrl: null,
      blockfrostProjectId: null,
      demeterApiKey: null,
      koiosApiKey: null,
      deploymentPath: resolve("../off-chain/carrot.deployment.json"),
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
      blockfrostProjectId: null,
      demeterApiKey: null,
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

  it("GET /chain/deployment answers 404 in mock mode and serves deployment JSON in real mode", async () => {
    const t = await makeApp();
    try {
      await t.http.get("/chain/deployment").expect(404);
    } finally {
      await t.close();
    }

    const dir = mkdtempSync(join(tmpdir(), "carrot-deploy-ctrl-"));
    const deployPath = join(dir, "carrot.deployment.json");
    const sample = {
      network: "preprod" as const,
      networkId: 0 as const,
      settings: {
        seedUtxo: { txHash: "aa".repeat(32), outputIndex: 0 },
        authKeyHash: "11".repeat(28),
        applyDelay: 0,
      },
      referenceScripts: {},
      escrowStakeRegistered: false,
    };
    const prevPath = process.env.CARROT_DEPLOYMENT_FILE;
    const prevIndexer = process.env.INDEXER_URL;
    try {
      saveCarrotDeployment(sample, deployPath);
      process.env.CARROT_DEPLOYMENT_FILE = deployPath;
      process.env.INDEXER_URL = "http://localhost:8080/api/v1/";
      const ctrl = new ChainController({
        ...loadConfig({ NODE_ENV: "test", CARDANO_NETWORK: "preprod" }),
        chain: "real",
      }, null);
      expect(ctrl.deployment()).toEqual({
        network: "preprod",
        deployment: sample,
        indexerUrl: "http://localhost:8080/api/v1/",
        provider: "koios",
      });
    } finally {
      if (prevPath === undefined) delete process.env.CARROT_DEPLOYMENT_FILE;
      else process.env.CARROT_DEPLOYMENT_FILE = prevPath;
      if (prevIndexer === undefined) delete process.env.INDEXER_URL;
      else process.env.INDEXER_URL = prevIndexer;
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
