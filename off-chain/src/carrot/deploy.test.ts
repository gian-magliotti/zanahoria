import { SETTINGS_TOKEN_NAME, settingsTypedScript } from "@contracts-library/meshjs";
import { describe, expect, it, vi } from "vitest";
import type { PlatformConfig } from "zanahoria-shared/domain";

import type { BuiltTx } from "@meshsdk/core";

import { bundledBlueprint } from "../blueprint.generated.js";
import type { Blueprint } from "./blueprint.js";
import type { CarrotDeployment, GlobalScriptKey, OutRef } from "./deployment.js";
import {
  DEFAULT_MAX_TX_SIZE,
  deployCarrot,
  fetchMaxTxSize,
  GLOBAL_SCRIPT_KEYS,
  missingReferenceScripts,
  planReferenceScriptBatches,
  REFERENCE_SCRIPT_TX_OVERHEAD,
  referenceScriptOutRefs,
  scriptSize,
} from "./deploy.js";
import { BLUEPRINT_CONTRACT, resolveScripts } from "./scripts.js";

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

describe("reference scripts split by tx size", () => {
  const EMPTY: CarrotDeployment = {
    ...FULL_DEPLOYMENT,
    referenceScripts: {},
    escrowStakeRegistered: false,
  };
  // The real validators: ~16.8 KB of scripts, more than one 16 KB tx.
  const REAL_SCRIPTS = resolveScripts(bundledBlueprint, EMPTY);
  const budget = DEFAULT_MAX_TX_SIZE - REFERENCE_SCRIPT_TX_OVERHEAD;
  const sizeOf = (keys: GlobalScriptKey[]) =>
    keys.reduce((n, k) => n + scriptSize(REAL_SCRIPTS[k].code), 0);

  /** A hook that publishes each batch as its own tx: hash per call, index per key. */
  const fakePublisher = () => {
    let call = 0;
    return vi.fn(async (keys: GlobalScriptKey[]) => {
      const txHash = String(++call).padStart(2, "0").repeat(32);
      const out: Partial<Record<GlobalScriptKey, OutRef>> = {};
      keys.forEach((k, outputIndex) => (out[k] = { txHash, outputIndex }));
      return out;
    });
  };

  it("never puts the 5 real scripts in one tx, and each batch fits the budget", () => {
    expect(sizeOf([...GLOBAL_SCRIPT_KEYS])).toBeGreaterThan(budget);
    const batches = planReferenceScriptBatches(REAL_SCRIPTS, GLOBAL_SCRIPT_KEYS);
    expect(batches.length).toBeGreaterThan(1);
    expect(batches.flat().sort()).toEqual([...GLOBAL_SCRIPT_KEYS].sort());
    for (const batch of batches) expect(sizeOf(batch)).toBeLessThanOrEqual(budget);
  });

  it("packs first-fit decreasing and puts an oversized script alone", () => {
    // Budget = maxTxSize - REFERENCE_SCRIPT_TX_OVERHEAD.
    const fake = (bytes: number) => ({ code: "00".repeat(bytes) });
    const scripts = {
      ticketReference: fake(1_000),
      escrow: fake(2_500),
      tickets: fake(5_500),
      lot: fake(5_200),
      event: fake(2_500),
    } as Parameters<typeof planReferenceScriptBatches>[0];
    // 14 000 B: tickets + lot + escrow (13 200), then event + ticketReference.
    expect(planReferenceScriptBatches(scripts, GLOBAL_SCRIPT_KEYS, 16_384)).toEqual([
      ["ticketReference", "event"],
      ["escrow", "tickets", "lot"],
    ]);
    // 4 616 B: tickets and lot exceed it and go alone.
    expect(planReferenceScriptBatches(scripts, GLOBAL_SCRIPT_KEYS, 7_000)).toEqual([
      ["ticketReference", "escrow"],
      ["tickets"],
      ["lot"],
      ["event"],
    ]);
    expect(planReferenceScriptBatches(scripts, [], 16_384)).toEqual([]);
  });

  it("reads maxTxSize from the provider, else falls back to 16384", async () => {
    const withParams = { fetchProtocolParameters: async () => ({ maxTxSize: 20_000 }) };
    const failing = {
      fetchProtocolParameters: async () => {
        throw new Error("unsupported");
      },
    };
    expect(await fetchMaxTxSize(withParams as never)).toBe(20_000);
    expect(await fetchMaxTxSize(failing as never)).toBe(DEFAULT_MAX_TX_SIZE);
    expect(await fetchMaxTxSize(undefined)).toBe(DEFAULT_MAX_TX_SIZE);
  });

  it("records each script at the real index of its labelled output", () => {
    const txHash = "ee".repeat(32);
    // Change first, then the script outputs out of key order.
    const built = {
      txHash,
      outputs: [
        { txHash, outputIndex: 0, change: true },
        { txHash, outputIndex: 1, label: "lot" },
        { txHash, outputIndex: 2, label: "tickets" },
      ],
    } as unknown as BuiltTx;
    expect(referenceScriptOutRefs(built, ["tickets", "lot"])).toEqual({
      tickets: { txHash, outputIndex: 2 },
      lot: { txHash, outputIndex: 1 },
    });
  });

  it("resumes from Settings with 0 scripts: no relaunch, publishes all 5 in batches", async () => {
    const onLaunch = vi.fn();
    const onDeployRef = fakePublisher();
    const onProgress = vi.fn();

    const result = await deployCarrot({
      provider: undefined as never,
      wallet: undefined as never,
      network: "preview",
      deploymentNetwork: "devnet",
      blueprint: bundledBlueprint,
      config: SAMPLE_CONFIG,
      existing: EMPTY,
      hooks: {
        launchSettings: onLaunch,
        deployReferenceScripts: onDeployRef,
        registerEscrowStake: async () => "dd".repeat(32),
        onProgress,
      },
    });

    expect(onLaunch).not.toHaveBeenCalled();
    expect(result.actionsTaken.launchedSettings).toBe(false);
    expect(onDeployRef.mock.calls.length).toBeGreaterThan(1);
    for (const [keys] of onDeployRef.mock.calls) {
      expect(sizeOf(keys)).toBeLessThanOrEqual(budget);
    }
    expect([...result.actionsTaken.deployedReferenceScripts].sort()).toEqual(
      [...GLOBAL_SCRIPT_KEYS].sort(),
    );
    expect(missingReferenceScripts(result.deployment.referenceScripts)).toEqual([]);
    expect(result.deployment.settings).toEqual(EMPTY.settings);
    // Each script keeps the out ref of its own tx and position in it.
    onDeployRef.mock.calls.forEach(([keys], call) => {
      const txHash = String(call + 1).padStart(2, "0").repeat(32);
      keys.forEach((k, outputIndex) =>
        expect(result.deployment.referenceScripts[k]).toEqual({ txHash, outputIndex }),
      );
    });
  });

  it("checkpoints after Settings, after each scripts tx and after the escrow stake", async () => {
    const onDeployRef = fakePublisher();
    const progress: CarrotDeployment[] = [];

    const result = await deployCarrot({
      provider: undefined as never,
      wallet: undefined as never,
      network: "preview",
      deploymentNetwork: "devnet",
      blueprint: bundledBlueprint,
      config: SAMPLE_CONFIG,
      existing: null,
      hooks: {
        launchSettings: async () => EMPTY.settings,
        deployReferenceScripts: onDeployRef,
        registerEscrowStake: async () => "dd".repeat(32),
        onProgress: (d) => {
          progress.push(d);
        },
      },
    });

    const batches = onDeployRef.mock.calls.length;
    expect(progress).toHaveLength(1 + batches + 1);
    expect(progress[0]).toMatchObject({ settings: EMPTY.settings, referenceScripts: {} });
    for (let i = 1; i <= batches; i++) {
      const recorded = Object.keys(progress[i]!.referenceScripts).length;
      expect(recorded).toBe(onDeployRef.mock.calls.slice(0, i).flatMap(([keys]) => keys).length);
      expect(progress[i]!.escrowStakeRegistered).toBe(false);
    }
    expect(progress.at(-1)).toEqual(result.deployment);
    expect(result.deployment.escrowStakeRegistered).toBe(true);
  });

  it("keeps the first scripts tx on record when the second one fails", async () => {
    let saved: CarrotDeployment | null = null;
    let call = 0;
    const onRegisterStake = vi.fn();

    await expect(
      deployCarrot({
        provider: undefined as never,
        wallet: undefined as never,
        network: "preview",
        deploymentNetwork: "devnet",
        blueprint: bundledBlueprint,
        config: SAMPLE_CONFIG,
        existing: EMPTY,
        hooks: {
          deployReferenceScripts: async (keys) => {
            if (++call === 2) throw new Error("submit failed");
            const out: Partial<Record<GlobalScriptKey, OutRef>> = {};
            keys.forEach((k, outputIndex) => (out[k] = { txHash: "01".repeat(32), outputIndex }));
            return out;
          },
          registerEscrowStake: onRegisterStake,
          onProgress: (d) => {
            saved = d;
          },
        },
      }),
    ).rejects.toThrow("submit failed");

    const first = planReferenceScriptBatches(REAL_SCRIPTS, GLOBAL_SCRIPT_KEYS)[0]!;
    expect(saved).not.toBeNull();
    expect(Object.keys(saved!.referenceScripts).sort()).toEqual([...first].sort());
    expect(onRegisterStake).not.toHaveBeenCalled();

    // The next run, from the checkpoint, publishes only the rest.
    const rest = fakePublisher();
    await deployCarrot({
      provider: undefined as never,
      wallet: undefined as never,
      network: "preview",
      deploymentNetwork: "devnet",
      blueprint: bundledBlueprint,
      config: SAMPLE_CONFIG,
      existing: saved,
      hooks: { deployReferenceScripts: rest, registerEscrowStake: async () => "dd".repeat(32) },
    });
    expect(rest.mock.calls.flatMap(([keys]) => keys).sort()).toEqual(
      GLOBAL_SCRIPT_KEYS.filter((k) => !first.includes(k)).sort(),
    );
  });
});
