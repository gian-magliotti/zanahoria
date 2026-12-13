import {
  cst,
  serializeNativeScript,
  toUtxo,
  type TxWallet,
  type UtxoInput,
} from "@meshsdk/core";

import type { OutRef } from "../deployment.js";

/**
 * Unspendable enterprise script address derived from Cardano's minimal
 * always-fail native script (`RequireAnyOf []`, CBOR `820280`).
 *
 * Publishing protocol reference scripts here guarantees no wallet can ever
 * accidentally spend and destroy them via coin selection.
 */
export function alwaysFailReferenceAddress(networkId: 0 | 1): string {
  return serializeNativeScript({ type: "any", scripts: [] }, undefined, networkId)
    .address;
}

/** The outputs a transaction spends, from its CBOR. */
export function spentOutRefs(txHex: string): OutRef[] {
  return cst
    .deserializeTx(txHex)
    .body()
    .inputs()
    .values()
    .map((i) => ({ txHash: i.transactionId(), outputIndex: Number(i.index()) }));
}

/** Where a wallet's UTxO is, given as CIP-30 CBOR or as an object. */
export function locateUtxo(utxo: UtxoInput): OutRef & { address: string } {
  const { txHash, outputIndex, address } = toUtxo(utxo);
  return { txHash, outputIndex, address };
}

function outRefKey(txHash: string, outputIndex: number): string {
  return `${txHash.toLowerCase()}#${outputIndex}`;
}

function hasReferenceScriptMetadata(item: unknown): boolean {
  if (typeof item !== "object" || item === null) return false;
  const output = (
    item as { output?: { scriptRef?: unknown; scriptHash?: unknown } }
  ).output;
  if (!output) return false;
  return (
    (typeof output.scriptRef === "string" && output.scriptRef.length > 0) ||
    (typeof output.scriptHash === "string" && output.scriptHash.length > 0)
  );
}

/**
 * Exclude any UTxO carrying a reference script (`scriptRef` / `scriptHash`) or
 * matching one of `protectedRefs` so coin selection can never consume live
 * protocol reference scripts even when they sit at a spendable wallet address.
 *
 * Works transparently for both Mesh `UTxO` objects and raw CIP-30 CBOR strings.
 */
export function excludeReferenceScriptUtxos<T extends UtxoInput>(
  utxos: readonly T[],
  protectedRefs: readonly OutRef[] = [],
): T[] {
  const protectedSet = new Set(
    protectedRefs.map((r) => outRefKey(r.txHash, r.outputIndex)),
  );
  return utxos.filter((item) => {
    if (hasReferenceScriptMetadata(item)) return false;
    const normalized = toUtxo(item);
    if (normalized.script !== undefined) return false;
    if (protectedSet.has(outRefKey(normalized.txHash, normalized.outputIndex))) {
      return false;
    }
    return true;
  });
}

/**
 * Wrap any `TxWallet` (`MeshWallet`, UTXOS, or raw CIP-30 API) so `getUtxos`
 * and `getCollateral` never expose reference-script UTxOs (or explicit
 * `protectedRefs`) to Mesh's coin selection.
 */
export function protectReferenceScriptsWallet<W extends TxWallet>(
  wallet: W,
  protectedRefs: readonly OutRef[] = [],
): W {
  return new Proxy(wallet, {
    get(target, prop, receiver) {
      if (prop === "getUtxos") {
        const orig = Reflect.get(target, prop, receiver) as
          | ((...args: unknown[]) => Promise<readonly UtxoInput[] | null | undefined>)
          | undefined;
        if (typeof orig !== "function") return orig;
        return async (...args: unknown[]) => {
          const raw = await orig.apply(target, args);
          // CIP-30: null when the wallet has nothing to give, e.g. no collateral set apart.
          if (raw == null) return undefined;
          return excludeReferenceScriptUtxos(raw, protectedRefs);
        };
      }
      if (prop === "getCollateral") {
        const orig = Reflect.get(target, prop, receiver) as
          | ((...args: unknown[]) => Promise<readonly UtxoInput[] | null | undefined>)
          | undefined;
        if (typeof orig !== "function") return orig;
        return async (...args: unknown[]) => {
          const raw = await orig.apply(target, args);
          // CIP-30: null when the wallet has nothing to give, e.g. no collateral set apart.
          if (raw == null) return undefined;
          return excludeReferenceScriptUtxos(raw, protectedRefs);
        };
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}
