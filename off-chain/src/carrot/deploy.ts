import { registerWithdrawalScript } from "@contracts-library/meshjs";
import {
  type BuiltTx,
  networkConfig,
  type NetworkInput,
  output,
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

/**
 * Build an unsigned transaction that publishes one UTxO with `scriptRef` for
 * each requested global validator (default: all 5). Returns `null` if `keys`
 * is empty.
 */
export async function buildDeployReferenceScripts(input: {
  provider: ChainProvider;
  wallet: TxWallet;
  network: NetworkInput;
  scripts: ResolvedScripts;
  keys?: GlobalScriptKey[];
  recipientAddress?: string;
}): Promise<{ built: BuiltTx; keys: GlobalScriptKey[] } | null> {
  const keys = input.keys ?? [...GLOBAL_SCRIPT_KEYS];
  if (keys.length === 0) return null;

  const builder = new TxBuilder({
    network: input.network,
    provider: input.provider,
  });
  const { changeAddress } = await builder.readPayer(input.wallet);
  const recipient = input.recipientAddress ?? changeAddress;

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

  const built = await builder.build(parts, { payer: input.wallet });
  return { built, keys };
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
}): Promise<BuiltTx> {
  const builder = new TxBuilder({
    network: input.network,
    provider: input.provider,
  });
  const part = registerWithdrawalScript({
    code: input.scripts.escrow.code,
    version: LANGUAGE_VERSION,
  });
  return builder.build([part], { payer: input.wallet });
}

export type DeployHooks = {
  launchSettings?: () => Promise<SettingsDeployment>;
  deployReferenceScripts?: (
    keys: GlobalScriptKey[],
    scripts: ResolvedScripts,
  ) => Promise<Partial<Record<GlobalScriptKey, OutRef>>>;
  registerEscrowStake?: (scripts: ResolvedScripts) => Promise<string>;
  waitForTx?: (txHash: string) => Promise<void>;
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

/**
 * Idempotent Carrot deployment orchestrator (L3.4):
 *   1. Launch platform Settings if `existing` is absent.
 *   2. Publish any missing global reference script UTxOs.
 *   3. Register the escrow script's stake credential if not yet registered.
 *
 * Running it again with the returned `CarrotDeployment` submits 0 transactions.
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
  }

  const missing = missingReferenceScripts(deployment.referenceScripts);
  const needsEscrowStake = !deployment.escrowStakeRegistered;

  if (missing.length === 0 && !needsEscrowStake) {
    return { deployment, actionsTaken };
  }

  const scripts = resolveScripts(input.blueprint, deployment);

  if (missing.length > 0) {
    if (input.hooks?.deployReferenceScripts) {
      const added = await input.hooks.deployReferenceScripts(missing, scripts);
      Object.assign(deployment.referenceScripts, added);
    } else {
      const deployed = await buildDeployReferenceScripts({
        provider: input.provider,
        wallet: input.wallet,
        network: input.network,
        scripts,
        keys: missing,
        recipientAddress: input.recipientAddress,
      });
      if (deployed) {
        await deployed.built.sign();
        await deployed.built.submit();
        const { txHash } = deployed.built;
        if (input.hooks?.waitForTx) {
          await input.hooks.waitForTx(txHash);
        }
        deployed.keys.forEach((key, index) => {
          deployment.referenceScripts[key] = { txHash, outputIndex: index };
        });
      }
    }
    actionsTaken.deployedReferenceScripts = missing;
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
      });
      await built.sign();
      await built.submit();
      if (input.hooks?.waitForTx) {
        await input.hooks.waitForTx(built.txHash);
      }
    }
    deployment.escrowStakeRegistered = true;
    actionsTaken.registeredEscrowStake = true;
  }

  return { deployment, actionsTaken };
}
