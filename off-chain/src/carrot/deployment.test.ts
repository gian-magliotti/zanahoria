import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { loadCarrotDeployment, saveCarrotDeployment } from "../node.js";
import {
  type CarrotDeployment,
  parseCarrotDeployment,
  serializeCarrotDeployment,
} from "./deployment.js";

const SAMPLE_DEPLOYMENT: CarrotDeployment = {
  network: "preview",
  networkId: 0,
  settings: {
    seedUtxo: { txHash: "aa".repeat(32), outputIndex: 0 },
    authKeyHash: "11".repeat(28),
    applyDelay: 60_000,
  },
  referenceScripts: {
    ticketReference: { txHash: "bb".repeat(32), outputIndex: 0 },
    escrow: { txHash: "bb".repeat(32), outputIndex: 1 },
    tickets: { txHash: "bb".repeat(32), outputIndex: 2 },
    lot: { txHash: "bb".repeat(32), outputIndex: 3 },
    event: { txHash: "bb".repeat(32), outputIndex: 4 },
  },
  escrowStakeRegistered: true,
};

describe("Carrot deployment file (L3.3)", () => {
  it("round-trips CarrotDeployment through JSON serialization", () => {
    const json = serializeCarrotDeployment(SAMPLE_DEPLOYMENT);
    expect(parseCarrotDeployment(json)).toEqual(SAMPLE_DEPLOYMENT);
  });

  it("rejects malformed deployment JSON", () => {
    expect(() => parseCarrotDeployment("{}")).toThrow();
    expect(() =>
      parseCarrotDeployment(JSON.stringify({ ...SAMPLE_DEPLOYMENT, networkId: 9 })),
    ).toThrow();
  });

  it("saves and loads carrot.deployment.json on disk and returns null when absent", () => {
    const dir = mkdtempSync(join(tmpdir(), "carrot-deploy-"));
    try {
      const file = join(dir, "carrot.deployment.json");
      expect(loadCarrotDeployment(file)).toBeNull();
      saveCarrotDeployment(SAMPLE_DEPLOYMENT, file);
      expect(loadCarrotDeployment(file)).toEqual(SAMPLE_DEPLOYMENT);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
