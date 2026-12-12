import { SETTINGS_TOKEN_NAME, settingsTypedScript } from "@contracts-library/meshjs";
import { describe, expect, it, vi } from "vitest";
import {
  BlueprintMissingError,
  type CarrotClient,
} from "zanahoria-shared/domain";

import type { Blueprint, ChainProvider } from "./blueprint.js";
import { createCarrotClient } from "./client.js";
import type { CarrotDeployment } from "./deployment.js";
import { BLUEPRINT_CONTRACT } from "./scripts.js";

const SAMPLE_V3_CODE = settingsTypedScript({
  seedUtxo: { txHash: "00".repeat(32), outputIndex: 0 },
  proposeAuth: { kind: "key", hash: "11".repeat(28) },
  applyAuth: { kind: "key", hash: "11".repeat(28) },
  applyDelay: 0,
  settingsTokenName: SETTINGS_TOKEN_NAME,
}).code;

const MOCK_BLUEPRINT: Blueprint = {
  validators: BLUEPRINT_CONTRACT.map((s) => ({
    title: s.title,
    compiledCode: SAMPLE_V3_CODE,
    parameters: s.params.map((p) => ({ title: p })),
  })),
};

const DEPLOYMENT: CarrotDeployment = {
  network: "preview",
  networkId: 0,
  settings: {
    seedUtxo: { txHash: "aa".repeat(32), outputIndex: 0 },
    authKeyHash: "11".repeat(28),
    applyDelay: 0,
  },
  referenceScripts: {},
  escrowStakeRegistered: true,
};

describe("createCarrotClient (L3.14)", () => {
  it("throws BlueprintMissingError when no blueprint is provided or bundled", () => {
    expect(() =>
      createCarrotClient({
        provider: {} as ChainProvider,
        wallet: undefined as never,
        network: "preview",
        deployment: DEPLOYMENT,
        blueprint: null,
      }),
    ).toThrow(BlueprintMissingError);
  });

  it("satisfies CarrotClient and delegates queries and submit to provider", async () => {
    const submitTx = vi.fn(async () => "ab".repeat(32));
    const fetchAddressUTxOs = vi.fn(async () => []);
    const provider = {
      submitTx,
      fetchAddressUTxOs,
    } as unknown as ChainProvider;

    const client: CarrotClient = createCarrotClient({
      provider,
      wallet: undefined as never,
      network: "preview",
      deployment: DEPLOYMENT,
      blueprint: MOCK_BLUEPRINT,
    });

    expect(await client.listEvents()).toEqual([]);
    expect(await client.submit("deadbeef")).toBe("ab".repeat(32));
    expect(submitTx).toHaveBeenCalledWith("deadbeef");
  });
});
