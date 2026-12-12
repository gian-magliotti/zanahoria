import { SETTINGS_TOKEN_NAME, settingsTypedScript } from "@contracts-library/meshjs";
import { describe, expect, it, vi } from "vitest";
import type { PlatformConfig } from "zanahoria-shared/domain";

import type { Blueprint } from "./blueprint.js";
import type { CarrotDeployment } from "./deployment.js";
import { deployCarrot, GLOBAL_SCRIPT_KEYS, missingReferenceScripts } from "./deploy.js";
import { BLUEPRINT_CONTRACT } from "./scripts.js";

const SAMPLE_CONFIG: PlatformConfig = {
  platformPkh: "11".repeat(28),
  feeBp: 250,
  feeFixed: 500_000n,
  resaleFeeBp: 100,
  paused: false,
};

const FULL_DEPLOYMENT: CarrotDeployment = {
  network: "devnet",
  networkId: 0,
  settings: {
    seedUtxo: { txHash: "aa".repeat(32), outputIndex: 0 },
    authKeyHash: "11".repeat(28),
    applyDelay: 0,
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

const SAMPLE_V3_CODE = settingsTypedScript({
  seedUtxo: { txHash: "00".repeat(32), outputIndex: 0 },
  proposeAuth: { kind: "key", hash: "11".repeat(28) },
  applyAuth: { kind: "key", hash: "11".repeat(28) },
  applyDelay: 0,
  settingsTokenName: SETTINGS_TOKEN_NAME,
}).code;

const DUMMY_BLUEPRINT: Blueprint = {
  validators: BLUEPRINT_CONTRACT.map((s) => ({
    title: s.title,
    compiledCode: SAMPLE_V3_CODE,
    parameters: s.params.map((p) => ({ title: p })),
  })),
};

describe("Carrot deploy orchestrator (L3.4)", () => {
  it("computes missingReferenceScripts accurately", () => {
    expect(missingReferenceScripts({})).toEqual([...GLOBAL_SCRIPT_KEYS]);
    expect(missingReferenceScripts(FULL_DEPLOYMENT.referenceScripts)).toEqual([]);
    expect(
      missingReferenceScripts({
        ticketReference: { txHash: "bb".repeat(32), outputIndex: 0 },
        escrow: { txHash: "bb".repeat(32), outputIndex: 1 },
      }),
    ).toEqual(["tickets", "lot", "event"]);
  });

  it("is idempotent when a complete deployment already exists (submits 0 txs)", async () => {
    const onLaunch = vi.fn();
    const onDeployRef = vi.fn();
    const onRegisterStake = vi.fn();

    const result = await deployCarrot({
      provider: undefined as never,
      wallet: undefined as never,
      network: "preview",
      deploymentNetwork: "devnet",
      blueprint: DUMMY_BLUEPRINT,
      config: SAMPLE_CONFIG,
      existing: FULL_DEPLOYMENT,
      hooks: {
        launchSettings: onLaunch,
        deployReferenceScripts: onDeployRef,
        registerEscrowStake: onRegisterStake,
      },
    });

    expect(result.deployment).toEqual(FULL_DEPLOYMENT);
    expect(result.actionsTaken).toEqual({
      launchedSettings: false,
      deployedReferenceScripts: [],
      registeredEscrowStake: false,
    });
    expect(onLaunch).not.toHaveBeenCalled();
    expect(onDeployRef).not.toHaveBeenCalled();
    expect(onRegisterStake).not.toHaveBeenCalled();
  });

  it("runs only the missing steps on a partial deployment", async () => {
    const partial: CarrotDeployment = {
      ...FULL_DEPLOYMENT,
      referenceScripts: {
        ticketReference: FULL_DEPLOYMENT.referenceScripts.ticketReference,
        escrow: FULL_DEPLOYMENT.referenceScripts.escrow,
      },
      escrowStakeRegistered: false,
    };

    const onLaunch = vi.fn();
    const onDeployRef = vi.fn(async (keys) => {
      const out: Partial<CarrotDeployment["referenceScripts"]> = {};
      keys.forEach((k, idx) => {
        out[k] = { txHash: "cc".repeat(32), outputIndex: idx };
      });
      return out;
    });
    const onRegisterStake = vi.fn(async () => "dd".repeat(32));

    const result = await deployCarrot({
      provider: undefined as never,
      wallet: undefined as never,
      network: "preview",
      deploymentNetwork: "devnet",
      blueprint: DUMMY_BLUEPRINT,
      config: SAMPLE_CONFIG,
      existing: partial,
      hooks: {
        launchSettings: onLaunch,
        deployReferenceScripts: onDeployRef,
        registerEscrowStake: onRegisterStake,
      },
    });

    expect(onLaunch).not.toHaveBeenCalled();
    expect(onDeployRef).toHaveBeenCalledWith(["tickets", "lot", "event"], expect.any(Object));
    expect(onRegisterStake).toHaveBeenCalledTimes(1);
    expect(result.actionsTaken).toEqual({
      launchedSettings: false,
      deployedReferenceScripts: ["tickets", "lot", "event"],
      registeredEscrowStake: true,
    });
    expect(result.deployment.escrowStakeRegistered).toBe(true);
    expect(result.deployment.referenceScripts.lot).toEqual({
      txHash: "cc".repeat(32),
      outputIndex: 1,
    });
  });
});
