import { authorizationParts } from "@contracts-library/meshjs";
import {
  type BuiltTx,
  type NetworkInput,
  output,
  type PartEntry,
  pubKeyAddress,
  referenceInput,
  serializeAddressObj,
  spend,
  TxBuilder,
  type TxWallet,
  type UTxO,
} from "@meshsdk/core";
import {
  EVENT_TOKEN_NAME,
  type EventDatum,
  InvalidEventStateError,
  type Lovelace,
  type PolicyId,
  ValidationError,
  type VerificationKeyHash,
} from "zanahoria-shared/domain";

import { type ChainProvider, LANGUAGE_VERSION } from "../blueprint.js";
import {
  decodeEscrowDatum,
  decodeEventDatum,
  escrowActionToData,
} from "../codec.js";
import { releaseShares } from "../formulas.js";
import type { ResolvedScripts } from "../scripts.js";
import { protectReferenceScriptsWallet } from "./payer.js";

/** Default maximum escrow UTxOs spent per `Release` batch (spec §9 / D-13). */
export const DEFAULT_RELEASE_MAX_INPUTS = 40;

export type ReleaseBatch = {
  utxos: UTxO[];
  total: Lovelace;
  organizerShare: Lovelace;
  staffShares: { pkh: VerificationKeyHash; amount: Lovelace }[];
  aggregatedByPkh: Map<VerificationKeyHash, Lovelace>;
  paddingByPkh: Map<VerificationKeyHash, Lovelace>;
  totalPadding: Lovelace;
};

function isAdaOnly(utxo: UTxO): boolean {
  return utxo.output.amount.every((a) => a.unit === "lovelace");
}

function utxoLovelace(utxo: UTxO): Lovelace {
  let sum = 0n;
  for (const a of utxo.output.amount) {
    if (a.unit === "lovelace") sum += BigInt(a.quantity);
  }
  return sum;
}

/**
 * Group authentic ADA-only escrow UTxOs for `event` into `Release` batches of
 * at most `maxInputs` UTxOs (L3.12). Discards garbage UTxOs, UTxOs with extra
 * tokens, or UTxOs belonging to other events. Computes exact §8 shares and
 * min-UTxO padding per PKH (EC-L3-06).
 */
export function planBatches(
  utxos: readonly UTxO[],
  event: EventDatum,
  minUtxo: Lovelace = 1_000_000n,
  maxInputs: number = DEFAULT_RELEASE_MAX_INPUTS,
): ReleaseBatch[] {
  if (!Number.isInteger(maxInputs) || maxInputs < 1) {
    throw new ValidationError("maxInputs must be an integer >= 1");
  }

  const valid: UTxO[] = [];
  for (const u of utxos) {
    if (!isAdaOnly(u)) continue;
    if (!u.output.plutusData) continue;
    try {
      const datum = decodeEscrowDatum(u.output.plutusData);
      if (datum.eventPolicy === event.eventPolicy) {
        valid.push(u);
      }
    } catch {
      // discard garbage UTxO (X-13)
    }
  }

  if (valid.length === 0) return [];

  const batches: ReleaseBatch[] = [];
  for (let i = 0; i < valid.length; i += maxInputs) {
    const slice = valid.slice(i, i + maxInputs);
    // Accounting uses actual UTxO lovelace, never datum.amount (D-8).
    const total = slice.reduce((acc, u) => acc + utxoLovelace(u), 0n);
    const { organizerShare, staffShares, aggregatedByPkh } = releaseShares(
      total,
      event.staff,
      event.organizer,
    );

    const paddingByPkh = new Map<VerificationKeyHash, Lovelace>();
    let totalPadding = 0n;
    for (const [pkh, amount] of aggregatedByPkh.entries()) {
      if (amount > 0n && amount < minUtxo) {
        const pad = minUtxo - amount;
        paddingByPkh.set(pkh, pad);
        totalPadding += pad;
      }
    }

    batches.push({
      utxos: slice,
      total,
      organizerShare,
      staffShares,
      aggregatedByPkh,
      paddingByPkh,
      totalPadding,
    });
  }

  return batches;
}

/**
 * Build Mesh 2 parts for one `escrow.Release` batch using withdraw-zero via
 * `@contracts-library/meshjs`'s `authorizationParts` (D-13, L3.12).
 */
export function buildReleaseBatchParts(input: {
  event: EventDatum;
  eventUtxo: UTxO;
  batch: ReleaseBatch;
  scripts: ResolvedScripts;
  /** Optional map of PKH -> registered base address (D-12). Falls back to enterprise address. */
  addressByPkh?: ReadonlyMap<VerificationKeyHash, string>;
  /** Optional on-chain UTxO holding the escrow reference script. */
  escrowReferenceUtxo?: UTxO;
}): { parts: PartEntry[] } {
  if (input.event.status !== "Distributing") {
    throw new InvalidEventStateError(
      `Cannot Release escrow when event status is ${input.event.status} (must be Distributing).`,
    );
  }
  if (input.batch.utxos.length === 0) {
    throw new ValidationError("Release batch cannot be empty.");
  }

  const { scripts, batch } = input;
  const releaseRedeemer = escrowActionToData({ kind: "Release" });

  const spendScript = input.escrowReferenceUtxo
    ? {
        reference: {
          txHash: input.escrowReferenceUtxo.input.txHash,
          outputIndex: input.escrowReferenceUtxo.input.outputIndex,
        },
        version: LANGUAGE_VERSION,
      }
    : { code: scripts.escrow.code, version: LANGUAGE_VERSION };

  const withdrawParts = authorizationParts(
    { kind: "script", hash: scripts.escrow.hash },
    input.escrowReferenceUtxo
      ? {
          reference: input.escrowReferenceUtxo,
          scriptHash: scripts.escrow.hash,
          redeemer: releaseRedeemer,
          version: LANGUAGE_VERSION,
        }
      : {
          scriptCbor: scripts.escrow.code,
          redeemer: releaseRedeemer,
          version: LANGUAGE_VERSION,
        },
  );

  const payoutOutputs: PartEntry[] = [];
  for (const [pkh, amount] of batch.aggregatedByPkh.entries()) {
    const pad = batch.paddingByPkh.get(pkh) ?? 0n;
    const address =
      input.addressByPkh?.get(pkh) ??
      serializeAddressObj(pubKeyAddress(pkh), scripts.networkId);
    payoutOutputs.push(
      output({
        address,
        value: { lovelace: amount + pad },
        label: `release-${pkh.slice(0, 8)}`,
      }),
    );
  }

  const parts: PartEntry[] = [
    ...batch.utxos.map((utxo, idx) =>
      spend.plutus({
        utxo,
        script: spendScript,
        redeemer: { data: releaseRedeemer },
        label: `escrow-${idx}`,
      }),
    ),
    ...withdrawParts,
    referenceInput({ utxo: input.eventUtxo, label: "event" }),
    ...payoutOutputs,
  ];

  return { parts };
}

function isBudgetError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return /exunits|budget|execution units|oversize|max tx size/i.test(err.message);
}

/**
 * Build the next `Release` batch transaction for `eventPolicy`, or return
 * `null` when the escrow for that event is empty. Automatically shrinks the
 * batch size if script evaluation exceeds ExUnits or tx size budget (EC-L3-05).
 */
export async function buildReleaseNextBatchTx(input: {
  provider: ChainProvider;
  wallet: TxWallet;
  network: NetworkInput;
  scripts: ResolvedScripts;
  eventPolicy: PolicyId;
  escrowStakeRegistered: boolean;
  addressByPkh?: ReadonlyMap<VerificationKeyHash, string>;
  resolveAddress?: (pkh: VerificationKeyHash) => Promise<string> | string;
  escrowReferenceUtxo?: UTxO;
  minUtxo?: Lovelace;
  maxInputs?: number;
}): Promise<{ built: BuiltTx; batch: ReleaseBatch } | null> {
  if (!input.escrowStakeRegistered) {
    throw new ValidationError(
      "Escrow stake credential is not registered. Run `just -f off-chain/Justfile deploy` first.",
    );
  }

  const [eventUtxos, escrowUtxos] = await Promise.all([
    input.provider.fetchAddressUTxOs(
      input.scripts.event.address,
      input.eventPolicy + EVENT_TOKEN_NAME,
    ),
    input.provider.fetchAddressUTxOs(input.scripts.escrow.address),
  ]);

  const eventUtxo = eventUtxos.find((u) => u.output.plutusData !== undefined);
  if (!eventUtxo) {
    throw new ValidationError(`Event ${input.eventPolicy} not found.`);
  }
  const event = decodeEventDatum(eventUtxo.output.plutusData!);

  let maxInputs = input.maxInputs ?? DEFAULT_RELEASE_MAX_INPUTS;
  const builder = new TxBuilder({
    network: input.network,
    provider: input.provider,
  });

  while (maxInputs >= 1) {
    const batches = planBatches(
      escrowUtxos,
      event,
      input.minUtxo ?? 1_000_000n,
      maxInputs,
    );
    if (batches.length === 0) return null;

    const batch = batches[0]!;
    const resolveAddress = input.resolveAddress;
    const addressByPkh = resolveAddress
      ? new Map(await Promise.all(
          [...batch.aggregatedByPkh.keys()].map(async (pkh) => [pkh, await resolveAddress(pkh)] as const),
        ))
      : input.addressByPkh;
    const { parts } = buildReleaseBatchParts({
      event,
      eventUtxo,
      batch,
      scripts: input.scripts,
      addressByPkh,
      escrowReferenceUtxo: input.escrowReferenceUtxo,
    });

    try {
      const built = await builder.build(parts, {
        payer: protectReferenceScriptsWallet(input.wallet),
      });
      return { built, batch };
    } catch (err) {
      if (!isBudgetError(err) || maxInputs === 1) throw err;
      maxInputs = Math.max(1, Math.floor(maxInputs / 2));
    }
  }
  return null;
}
