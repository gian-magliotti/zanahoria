import {
  applyParts,
  launchParts,
  proposalTiming,
  proposeParts,
  type SettingsDatum,
} from "@contracts-library/meshjs";
import {
  type BuiltTx,
  deserializeAddress,
  deserializeDatum,
  networkConfig,
  type NetworkInput,
  toMeshUtxo,
  TxBuilder,
  type TxWallet,
  type UTxO,
} from "@meshsdk/core";
import {
  type PlatformConfig,
  platformConfigSchema,
  ValidationError,
} from "zanahoria-shared/domain";

import {
  chainTime,
  PROPOSE_TTL_MS,
  type SettingsDeployment,
  settingsRefFor,
  settingsScriptFor,
} from "../settings.js";
import {
  type ChainProvider,
  findSettingsUtxo,
  type SettingsRef,
} from "./blueprint.js";
import { protectReferenceScriptsWallet } from "./tx/payer.js";
import {
  CodecError,
  decodePlatformSettingsJson,
  platformSettingsToData,
  type PlutusJson,
} from "./codec.js";

/** Current Carrot PlatformConfig and any pending proposal in Settings. */
export type PlatformState = {
  current: PlatformConfig;
  pending: { config: PlatformConfig; applyAfter: number } | null;
};

export type PlatformInput = {
  provider: ChainProvider;
  /** Required for `proposeConfig` / `applyConfig`; omitted for read-only callers (e.g. API). */
  wallet?: TxWallet;
  network: NetworkInput;
};

function constrIndex(value: PlutusJson | undefined): number | null {
  const index = value?.constructor;
  return typeof index === "number" || typeof index === "bigint"
    ? Number(index)
    : null;
}

function decodeOption(value: PlutusJson | undefined): PlutusJson | null {
  const idx = constrIndex(value);
  if (idx === 0) return value?.fields?.[0] ?? null;
  if (idx === 1) return null;
  throw new CodecError(`SettingsDatum Option: unexpected constructor ${String(idx)}`);
}

/**
 * Strictly decode a contracts-library `SettingsDatum<PlatformSettings>` inline
 * datum into `PlatformState` and the Mesh `SettingsDatum` needed by
 * `proposeParts` / `applyParts`.
 */
export function decodePlatformSettingsDatum(datumCbor: string): {
  state: PlatformState;
  datum: SettingsDatum;
} {
  const json = deserializeDatum<PlutusJson>(datumCbor);
  if (constrIndex(json) !== 0 || (json.fields?.length ?? 0) !== 3) {
    throw new CodecError("SettingsDatum must be Constr 0 with 3 fields");
  }
  const [currentNode, nextNode, nextApplyNode] = json.fields!;
  const current = decodePlatformSettingsJson(currentNode!).config;
  const nextVal = decodeOption(nextNode);
  const nextApplyVal = decodeOption(nextApplyNode);

  let pending: PlatformState["pending"] = null;
  if (nextVal !== null && nextApplyVal !== null) {
    if (nextApplyVal.int === undefined) {
      throw new CodecError("SettingsDatum.nextApply must be an Int");
    }
    pending = {
      config: decodePlatformSettingsJson(nextVal).config,
      applyAfter: Number(nextApplyVal.int),
    };
  } else if (nextVal !== null || nextApplyVal !== null) {
    throw new CodecError(
      "SettingsDatum next and nextApply must both be Some or both be None",
    );
  }

  return {
    state: { current, pending },
    datum: {
      current: platformSettingsToData({ config: current }),
      next: pending ? platformSettingsToData({ config: pending.config }) : null,
      nextApply: pending ? pending.applyAfter : null,
    },
  };
}

function paymentKeyHash(address: string): string {
  const { pubKeyHash } = deserializeAddress(address);
  if (!pubKeyHash) {
    throw new ValidationError("The wallet's change address has no payment key");
  }
  return pubKeyHash;
}

function validatePlatformConfig(config: PlatformConfig): PlatformConfig {
  const parsed = platformConfigSchema.safeParse(config);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues.map((i) => i.message).join("; "),
    );
  }
  return parsed.data;
}

/**
 * Build the unsigned transaction that launches a Carrot platform Settings
 * instance holding `PlatformSettings { config }`.
 */
export async function launchPlatform(
  input: Omit<PlatformInput, "wallet"> & {
    wallet: TxWallet;
    config: PlatformConfig;
    applyDelay?: number;
  },
): Promise<{ built: BuiltTx; deployment: SettingsDeployment }> {
  const config = validatePlatformConfig(input.config);
  const builder = new TxBuilder({
    network: input.network,
    provider: input.provider,
  });
  const safeWallet = protectReferenceScriptsWallet(input.wallet);
  const { utxos, changeAddress } = await builder.readPayer(safeWallet);
  const seed = utxos[0];
  if (seed === undefined) {
    throw new ValidationError("No UTxOs found in wallet");
  }

  const authKeyHash = paymentKeyHash(changeAddress);
  const deployment: SettingsDeployment = {
    seedUtxo: { txHash: seed.txHash, outputIndex: seed.outputIndex },
    authKeyHash,
    applyDelay: input.applyDelay ?? 0,
  };

  const parts = launchParts({
    script: settingsScriptFor(deployment),
    seedUtxo: toMeshUtxo(seed),
    datum: {
      current: platformSettingsToData({ config }),
      next: null,
      nextApply: null,
    },
    applyAuth: { kind: "key", hash: authKeyHash },
    networkId: networkConfig(input.network).networkId === 1 ? 1 : 0,
    // SettingsDatum<PlatformSettings> with both current + next populated
    // during proposeConfig requires ~1.60 ADA min-UTxO (exceeds the 1.5 ADA default).
    minUtxoLovelace: 2_500_000n,
  });
  const built = await builder.build(parts, { payer: safeWallet });
  return { built, deployment };
}

/**
 * A launched Carrot platform Settings instance: read `PlatformConfig`,
 * propose a new `PlatformConfig`, and apply a pending proposal once
 * `applyAfter` has passed.
 */
export class CarrotPlatform {
  readonly ref: SettingsRef;
  private readonly input: PlatformInput;
  private readonly deployment: SettingsDeployment;
  private readonly builder: TxBuilder;

  constructor(input: PlatformInput & { deployment: SettingsDeployment }) {
    this.input = {
      ...input,
      wallet: input.wallet
        ? protectReferenceScriptsWallet(input.wallet)
        : undefined,
    };
    this.deployment = input.deployment;
    this.ref = settingsRefFor(
      input.deployment,
      networkConfig(input.network).networkId,
    );
    this.builder = new TxBuilder({
      network: input.network,
      provider: input.provider,
    });
  }

  async fetch(): Promise<{
    utxo: UTxO;
    state: PlatformState;
    datum: SettingsDatum;
  }> {
    const utxo = await findSettingsUtxo(this.input.provider, this.ref);
    if (utxo === undefined) {
      throw new Error(
        `Settings UTxO not found at ${this.ref.address}. ` +
          "Deploy the platform first (`just -f off-chain/Justfile deploy`).",
      );
    }
    return { utxo, ...decodePlatformSettingsDatum(utxo.output.plutusData!) };
  }

  async read(): Promise<PlatformState> {
    return (await this.fetch()).state;
  }

  async getPlatformConfig(): Promise<PlatformConfig> {
    return (await this.fetch()).state.current;
  }

  /**
   * Build the unsigned transaction that proposes a new `PlatformConfig`.
   * Returns the unsigned tx and the earliest POSIX ms (`applyAfter`) when it
   * can be applied.
   */
  async proposeConfig(
    nextConfig: PlatformConfig,
    now?: number,
    ttlMs = PROPOSE_TTL_MS,
  ): Promise<{ built: BuiltTx; applyAfter: number }> {
    const validated = validatePlatformConfig(nextConfig);
    const validFrom = now ?? (await chainTime(this.input.provider));
    const { utxo, datum } = await this.fetch();
    const timing = {
      validFrom,
      applyDelay: this.deployment.applyDelay,
      ttlMs,
    };
    const parts = proposeParts({
      ...timing,
      script: settingsScriptFor(this.deployment),
      settingsUtxo: utxo,
      datum,
      newValue: platformSettingsToData({ config: validated }),
      proposeAuth: { kind: "key", hash: this.deployment.authKeyHash },
    });
    const wallet = this.input.wallet;
    if (!wallet) {
      throw new ValidationError("A signing wallet is required for proposeConfig.");
    }
    const built = await this.builder.build(parts, { payer: wallet });
    return { built, applyAfter: proposalTiming(timing).nextApply };
  }

  /**
   * Build the unsigned transaction that applies the pending `PlatformConfig`
   * proposal. Fails if there is no pending proposal or `now < applyAfter`.
   */
  async applyConfig(now?: number): Promise<BuiltTx> {
    const wallet = this.input.wallet;
    if (!wallet) {
      throw new ValidationError("A signing wallet is required for applyConfig.");
    }
    const validFrom = now ?? (await chainTime(this.input.provider));
    const { utxo, datum } = await this.fetch();
    const parts = applyParts({
      script: settingsScriptFor(this.deployment),
      settingsUtxo: utxo,
      datum,
      validFrom,
      applyAuth: { kind: "key", hash: this.deployment.authKeyHash },
    });
    return this.builder.build(parts, { payer: wallet });
  }
}
