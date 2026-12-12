import { registerWithdrawalScript } from "@contracts-library/meshjs";
import {
  type BuiltTx,
  networkConfig,
  type NetworkInput,
  output,
  outputOf,
  TxBuilder,
  type TxWallet,
} from "@meshsdk/core";
import type { PlatformConfig } from "zanahoria-shared/domain";

import type { SettingsDeployment } from "../settings.js";
import {
  type Blueprint,
  type ChainProvider,
  LANGUAGE_VERSION,
} from "./blueprint.js";
import type {
  CarrotDeployment,
  DeploymentNetwork,
  GlobalScriptKey,
  OutRef,
} from "./deployment.js";
import { launchPlatform } from "./platform.js";
import { type ResolvedScripts, resolveScripts } from "./scripts.js";
import {
  alwaysFailReferenceAddress,
  protectReferenceScriptsWallet,
} from "./tx/payer.js";

/** All 5 global Carrot validators deployed as reference scripts (§6). */
export const GLOBAL_SCRIPT_KEYS: readonly GlobalScriptKey[] = [
  "ticketReference",
  "escrow",
  "tickets",
  "lot",
  "event",
] as const;

/** Return which global validators are not yet recorded in `referenceScripts`. */
export function missingReferenceScripts(
  referenceScripts: Partial<Record<GlobalScriptKey, OutRef>>,
): GlobalScriptKey[] {
  return GLOBAL_SCRIPT_KEYS.filter((k) => referenceScripts[k] === undefined);
}

/** Ledger default `maxTxSize`, used when the provider cannot report it. */
export const DEFAULT_MAX_TX_SIZE = 16_384;

/**
 * Bytes of a reference-script transaction that are not script bytes: inputs,
 * outputs (addresses, values, CBOR framing), change, fee and the vkey witness.
 * Conservative: with the default `maxTxSize` it leaves ~14 KB for scripts.
 */
export const REFERENCE_SCRIPT_TX_OVERHEAD = 2_384;

/** Serialized size in bytes of a resolved script (its CBOR hex). */
export function scriptSize(code: string): number {
  return Math.ceil(code.length / 2);
}

/**
 * Split `keys` into groups whose scripts fit in one transaction each:
 * first-fit decreasing by script size against a budget of
 * `maxTxSize - REFERENCE_SCRIPT_TX_OVERHEAD`. A script larger than the budget
 * goes alone in its own group. Within a group the keys keep their
 * `GLOBAL_SCRIPT_KEYS` order; groups are ordered by their first key.
 */
export function planReferenceScriptBatches(
  scripts: Pick<ResolvedScripts, GlobalScriptKey>,
  keys: readonly GlobalScriptKey[],
  maxTxSize: number = DEFAULT_MAX_TX_SIZE,
): GlobalScriptKey[][] {
  const budget = maxTxSize - REFERENCE_SCRIPT_TX_OVERHEAD;
  const order = (k: GlobalScriptKey) => GLOBAL_SCRIPT_KEYS.indexOf(k);
  const sorted = [...keys].sort(
    (a, b) =>
      scriptSize(scripts[b].code) - scriptSize(scripts[a].code) ||
      order(a) - order(b),
  );
  const bins: { keys: GlobalScriptKey[]; size: number }[] = [];
  for (const key of sorted) {
    const size = scriptSize(scripts[key].code);
    const bin = bins.find((b) => b.size + size <= budget);
    if (bin) {
      bin.keys.push(key);
      bin.size += size;
    } else {
      bins.push({ keys: [key], size });
    }
  }
  return bins
    .map((b) => b.keys.sort((x, y) => order(x) - order(y)))
    .sort((x, y) => order(x[0]!) - order(y[0]!));
}

/**
 * The provider's current `maxTxSize`, or `DEFAULT_MAX_TX_SIZE` when the
 * provider cannot report it.
 */
export async function fetchMaxTxSize(
  provider: ChainProvider | undefined,
): Promise<number> {
  try {
    const params = await provider?.fetchProtocolParameters(Number.NaN);
    const size = Number(params?.maxTxSize);
    return Number.isFinite(size) && size > 0 ? size : DEFAULT_MAX_TX_SIZE;
  } catch {
    return DEFAULT_MAX_TX_SIZE;
  }
}

/**
 * Build an unsigned transaction that publishes one UTxO with `scriptRef` for
 * each requested global validator (default: all 5). Returns `null` if `keys`
 * is empty. The caller keeps the keys within one tx's size: see
 * `planReferenceScriptBatches`.
 *
 * Defaults `recipientAddress` to the unspendable always-fail script address
 * (`alwaysFailReferenceAddress`) so no wallet can accidentally spend the
 * published reference scripts via coin selection.
 */
export async function buildDeployReferenceScripts(input: {
  provider: ChainProvider;
  wallet: TxWallet;
  network: NetworkInput;
  scripts: ResolvedScripts;
  keys?: GlobalScriptKey[];
  recipientAddress?: string;
  protectedRefs?: readonly OutRef[];
}): Promise<{ built: BuiltTx; keys: GlobalScriptKey[] } | null> {
  const keys = input.keys ?? [...GLOBAL_SCRIPT_KEYS];
  if (keys.length === 0) return null;

  const builder = new TxBuilder({
    network: input.network,
    provider: input.provider,
  });
  const recipient =
    input.recipientAddress ??
    alwaysFailReferenceAddress(input.scripts.networkId);
  const safeWallet = protectReferenceScriptsWallet(
    input.wallet,
    input.protectedRefs,
  );

  const parts = keys.map((key) =>
    output({
      address: recipient,
      value: {},
      scriptRef: {
        code: input.scripts[key].code,
        version: LANGUAGE_VERSION,
      },
      label: key,
    }),
  );

  const built = await builder.build(parts, { payer: safeWallet });
  return { built, keys };
}

/** `referenceScripts` entries for the outputs of a reference-script tx. */
export function referenceScriptOutRefs(
  built: BuiltTx,
  keys: readonly GlobalScriptKey[],
): Partial<Record<GlobalScriptKey, OutRef>> {
  const out: Partial<Record<GlobalScriptKey, OutRef>> = {};
  for (const key of keys) {
    const { txHash, outputIndex } = outputOf(built, key);
    out[key] = { txHash, outputIndex };
  }
  return out;
}

/**
 * Build an unsigned transaction that registers the escrow validator's stake
 * credential on-chain (withdraw-zero pattern, spec §6 / §7.6).
 */
export async function buildRegisterEscrowStake(input: {
  provider: ChainProvider;
  wallet: TxWallet;
  network: NetworkInput;
  scripts: ResolvedScripts;
  protectedRefs?: readonly OutRef[];
}): Promise<BuiltTx> {
  const builder = new TxBuilder({
    network: input.network,
    provider: input.provider,
  });
  const part = registerWithdrawalScript({
    code: input.scripts.escrow.code,
    version: LANGUAGE_VERSION,
  });
  return builder.build([part], {
    payer: protectReferenceScriptsWallet(input.wallet, input.protectedRefs),
  });
}

export type DeployHooks = {
  launchSettings?: () => Promise<SettingsDeployment>;
  /**
   * Publishes one batch of reference scripts (keys already within one tx's
   * size) and returns their out refs. Called once per batch.
   */
  deployReferenceScripts?: (
    keys: GlobalScriptKey[],
    scripts: ResolvedScripts,
  ) => Promise<Partial<Record<GlobalScriptKey, OutRef>>>;
  registerEscrowStake?: (scripts: ResolvedScripts) => Promise<string>;
  waitForTx?: (txHash: string) => Promise<void>;
  /**
   * Checkpoint: called with the deployment so far after each confirmed step
   * (Settings launched, each reference-script tx, escrow stake registered),
   * so a failure midway leaves the progress on record for the next run.
   */
  onProgress?: (deployment: CarrotDeployment) => void | Promise<void>;
};

export type DeployCarrotInput = {
  provider: ChainProvider;
  wallet: TxWallet;
  network: NetworkInput;
  deploymentNetwork: DeploymentNetwork;
  blueprint: Blueprint | null;
  config: PlatformConfig;
  applyDelay?: number;
  existing?: CarrotDeployment | null;
  recipientAddress?: string;
  /** Overrides the provider's `maxTxSize` (default: read from the provider). */
  maxTxSize?: number;
  hooks?: DeployHooks;
};

export type DeployCarrotResult = {
  deployment: CarrotDeployment;
  actionsTaken: {
    launchedSettings: boolean;
    deployedReferenceScripts: GlobalScriptKey[];
    registeredEscrowStake: boolean;
  };
};

function snapshot(deployment: CarrotDeployment): CarrotDeployment {
  return { ...deployment, referenceScripts: { ...deployment.referenceScripts } };
}

/**
 * Idempotent Carrot deployment orchestrator (L3.4):
 *   1. Launch platform Settings if `existing` is absent.
 *   2. Publish any missing global reference script UTxOs, split into as many
 *      txs as `maxTxSize` requires.
 *   3. Register the escrow script's stake credential if not yet registered.
 *
 * After each confirmed tx it calls `hooks.onProgress` with the deployment so
 * far. Running it again with that (or the returned) `CarrotDeployment`
 * resumes from there; with a complete one it submits 0 transactions.
 */
export async function deployCarrot(
  input: DeployCarrotInput,
): Promise<DeployCarrotResult> {
  const actionsTaken: DeployCarrotResult["actionsTaken"] = {
    launchedSettings: false,
    deployedReferenceScripts: [],
    registeredEscrowStake: false,
  };

  let deployment: CarrotDeployment;

  if (input.existing) {
    deployment = {
      ...input.existing,
      referenceScripts: { ...input.existing.referenceScripts },
    };
  } else {
    let settings: SettingsDeployment;
    if (input.hooks?.launchSettings) {
      settings = await input.hooks.launchSettings();
    } else {
      const launched = await launchPlatform({
        provider: input.provider,
        wallet: input.wallet,
        network: input.network,
        config: input.config,
        applyDelay: input.applyDelay ?? 0,
      });
      await launched.built.sign();
      await launched.built.submit();
      if (input.hooks?.waitForTx) {
        await input.hooks.waitForTx(launched.built.txHash);
      }
      settings = launched.deployment;
    }

    const networkId: 0 | 1 =
      networkConfig(input.network).networkId === 1 ? 1 : 0;
    deployment = {
      network: input.deploymentNetwork,
      networkId,
      settings,
      referenceScripts: {},
      escrowStakeRegistered: false,
    };
    actionsTaken.launchedSettings = true;
    await input.hooks?.onProgress?.(snapshot(deployment));
  }

  const missing = missingReferenceScripts(deployment.referenceScripts);
  const needsEscrowStake = !deployment.escrowStakeRegistered;

  if (missing.length === 0 && !needsEscrowStake) {
    return { deployment, actionsTaken };
  }

  const scripts = resolveScripts(input.blueprint, deployment);

  const currentProtectedRefs = (): OutRef[] =>
    Object.values(deployment.referenceScripts).filter(
      (r): r is OutRef => r !== undefined,
    );

  if (missing.length > 0) {
    const maxTxSize = input.maxTxSize ?? (await fetchMaxTxSize(input.provider));
    const batches = planReferenceScriptBatches(scripts, missing, maxTxSize);
    for (const keys of batches) {
      let added: Partial<Record<GlobalScriptKey, OutRef>>;
      if (input.hooks?.deployReferenceScripts) {
        added = await input.hooks.deployReferenceScripts(keys, scripts);
      } else {
        const deployed = await buildDeployReferenceScripts({
          provider: input.provider,
          wallet: input.wallet,
          network: input.network,
          scripts,
          keys,
          recipientAddress: input.recipientAddress,
          protectedRefs: currentProtectedRefs(),
        });
        if (!deployed) continue;
        await deployed.built.sign();
        await deployed.built.submit();
        if (input.hooks?.waitForTx) {
          await input.hooks.waitForTx(deployed.built.txHash);
        }
        added = referenceScriptOutRefs(deployed.built, deployed.keys);
      }
      Object.assign(deployment.referenceScripts, added);
      actionsTaken.deployedReferenceScripts.push(...keys);
      await input.hooks?.onProgress?.(snapshot(deployment));
    }
  }

  if (needsEscrowStake) {
    if (input.hooks?.registerEscrowStake) {
      await input.hooks.registerEscrowStake(scripts);
    } else {
      const built = await buildRegisterEscrowStake({
        provider: input.provider,
        wallet: input.wallet,
        network: input.network,
        scripts,
        protectedRefs: currentProtectedRefs(),
      });
      await built.sign();
      await built.submit();
      if (input.hooks?.waitForTx) {
        await input.hooks.waitForTx(built.txHash);
      }
    }
    deployment.escrowStakeRegistered = true;
    actionsTaken.registeredEscrowStake = true;
    await input.hooks?.onProgress?.(snapshot(deployment));
  }

  return { deployment, actionsTaken };
}
