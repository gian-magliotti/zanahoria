import type { IFetcher, ISubmitter, UTxO } from "@meshsdk/core";
import { BlueprintMissingError } from "zanahoria-shared/domain";

import { bundledBlueprint } from "../blueprint.generated.js";

/** Plutus language version the on-chain validators are compiled to. */
export const LANGUAGE_VERSION = "V3" as const;

/**
 * Shape of the CIP-57 blueprint produced by the on-chain `aiken build`.
 */
export type Blueprint = {
  validators: { title: string; compiledCode: string; [key: string]: unknown }[];
  [key: string]: unknown;
};

/**
 * The Settings instance identifying the platform NFT and its script address.
 */
export type SettingsRef = {
  policyId: string;
  tokenName: string;
  address: string;
};

/**
 * Provider interface combining chain reads and tx submission.
 */
export type ChainProvider = IFetcher & ISubmitter;

/** The blueprint inlined at build time, or null if none was bundled (X-2). */
export { bundledBlueprint };

/** Whether a blueprint was bundled into this build. */
export function hasBundledBlueprint(): boolean {
  return bundledBlueprint !== null;
}

/**
 * Returns the bundled blueprint or throws `BlueprintMissingError` (X-2).
 */
export function requireBundledBlueprint(): Blueprint {
  if (bundledBlueprint === null) {
    throw new BlueprintMissingError();
  }
  return bundledBlueprint;
}

/**
 * Look up a validator by its `<validator>.<purpose>` suffix, returning null
 * when absent so consumers degrade gracefully while on-chain validators are
 * still being implemented (X-2, X-3).
 */
export function findValidatorOptional(
  blueprint: Blueprint,
  suffix: string,
): string | null {
  const validator = blueprint.validators.find(
    (v) => v.title === suffix || v.title.endsWith(`.${suffix}`),
  );
  return validator?.compiledCode ?? null;
}

/** Look up a validator by suffix, throwing if absent. */
export function findValidator(blueprint: Blueprint, suffix: string): string {
  const code = findValidatorOptional(blueprint, suffix);
  if (code === null) {
    const known = blueprint.validators.map((v) => v.title).join(", ");
    throw new Error(
      `Validator "${suffix}" not found in blueprint. Available: ${known}`,
    );
  }
  return code;
}

/** The UTxO holding the settings NFT, or undefined if it isn't on chain. */
export async function findSettingsUtxo(
  fetcher: IFetcher,
  settings: SettingsRef,
): Promise<UTxO | undefined> {
  const utxos = await fetcher.fetchAddressUTxOs(
    settings.address,
    settings.policyId + settings.tokenName,
  );
  return utxos.find((u) => u.output.plutusData !== undefined);
}
