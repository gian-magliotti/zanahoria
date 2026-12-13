import {
  deserializeAddress,
  toUtxo,
  type TxWallet,
  type UTxO,
} from "@meshsdk/core";
import { describe, expect, it } from "vitest";
import { ValidationError } from "zanahoria-shared/domain";

import { selectEventSeed } from "./createEvent.js";
import {
  alwaysFailReferenceAddress,
  excludeReferenceScriptUtxos,
  protectReferenceScriptsWallet,
} from "./payer.js";

const SAMPLE_ADDR = alwaysFailReferenceAddress(0);

const PLAIN_UTXO: UTxO = {
  input: { txHash: "11".repeat(32), outputIndex: 0 },
  output: {
    address: SAMPLE_ADDR,
    amount: [{ unit: "lovelace", quantity: "5000000" }],
  },
};

const SCRIPT_REF_UTXO: UTxO = {
  input: { txHash: "22".repeat(32), outputIndex: 0 },
  output: {
    address: SAMPLE_ADDR,
    amount: [{ unit: "lovelace", quantity: "25000000" }],
    scriptRef: "8200820280",
  },
};

const SCRIPT_HASH_ONLY_UTXO: UTxO = {
  input: { txHash: "33".repeat(32), outputIndex: 1 },
  output: {
    address: SAMPLE_ADDR,
    amount: [{ unit: "lovelace", quantity: "20000000" }],
    scriptHash: "ab".repeat(28),
  },
};

const PROTECTED_BY_REF_UTXO: UTxO = {
  input: { txHash: "aa".repeat(32), outputIndex: 2 },
  output: {
    address: SAMPLE_ADDR,
    amount: [{ unit: "lovelace", quantity: "30000000" }],
  },
};

describe("reference-script protection & always-fail address", () => {
  it("derives deterministic unspendable enterprise script addresses for testnet and mainnet", () => {
    const testAddr = alwaysFailReferenceAddress(0);
    const mainAddr = alwaysFailReferenceAddress(1);

    expect(testAddr.startsWith("addr_test1w")).toBe(true);
    expect(mainAddr.startsWith("addr1w")).toBe(true);
    expect(testAddr).toBe(alwaysFailReferenceAddress(0));

    const parsedTest = deserializeAddress(testAddr);
    const parsedMain = deserializeAddress(mainAddr);
    expect(parsedTest.scriptHash).toMatch(/^[0-9a-f]{56}$/);
    expect(parsedTest.scriptHash).toBe(parsedMain.scriptHash);
    expect(parsedTest.stakeCredentialHash).toBe("");
    expect(parsedTest.stakeScriptCredentialHash).toBe("");
  });

  it("excludes scriptRef, scriptHash, and explicitly protected OutRefs from UTxO lists", () => {
    const filtered = excludeReferenceScriptUtxos(
      [PLAIN_UTXO, SCRIPT_REF_UTXO, SCRIPT_HASH_ONLY_UTXO, PROTECTED_BY_REF_UTXO],
      [{ txHash: "AA".repeat(32), outputIndex: 2 }],
    );

    expect(filtered).toEqual([PLAIN_UTXO]);
  });

  it("wraps a wallet so getUtxos and getCollateral never expose reference-script UTxOs", async () => {
    const fakeWallet = {
      tag: "wallet-instance",
      async getChangeAddress() {
        return `${this.tag}:${SAMPLE_ADDR}`;
      },
      async getUtxos() {
        return [SCRIPT_REF_UTXO, PROTECTED_BY_REF_UTXO, PLAIN_UTXO];
      },
      async getCollateral() {
        return [SCRIPT_REF_UTXO, PLAIN_UTXO];
      },
    } as unknown as TxWallet & {
      getChangeAddress(): Promise<string>;
      getUtxos(): Promise<UTxO[]>;
      getCollateral(): Promise<UTxO[]>;
    };

    const safe = protectReferenceScriptsWallet(fakeWallet, [
      { txHash: "aa".repeat(32), outputIndex: 2 },
    ]);

    expect(await safe.getChangeAddress()).toBe(`wallet-instance:${SAMPLE_ADDR}`);
    expect(await safe.getUtxos()).toEqual([PLAIN_UTXO]);
    expect(await safe.getCollateral()).toEqual([PLAIN_UTXO]);
  });

  it("preserves undefined from CIP-30 wallets when getCollateral returns undefined", async () => {
    const cip30 = {
      async getChangeAddress() {
        return SAMPLE_ADDR;
      },
      async getUtxos() {
        return undefined;
      },
      async getCollateral() {
        return undefined;
      },
    } as unknown as TxWallet & {
      getUtxos(): Promise<undefined>;
      getCollateral(): Promise<undefined>;
    };

    const safe = protectReferenceScriptsWallet(cip30);
    expect(await safe.getUtxos()).toBeUndefined();
    expect(await safe.getCollateral()).toBeUndefined();
  });

  it("selectEventSeed refuses UTxOs that carry a reference script", () => {
    const refUtxo = toUtxo(SCRIPT_REF_UTXO);
    const plainUtxo = toUtxo(PLAIN_UTXO);

    expect(selectEventSeed([refUtxo, plainUtxo])).toEqual(plainUtxo);
    expect(() => selectEventSeed([refUtxo])).toThrow(ValidationError);
  });

  // Regression: wallets without collateral set apart couldn't create events.
  it.each([null, undefined])("accepts a wallet that answers %s (CIP-30)", async (nothing) => {
    const wallet = protectReferenceScriptsWallet({
      getUtxos: async () => nothing,
      getCollateral: async () => nothing,
    } as unknown as TxWallet) as unknown as Record<"getUtxos" | "getCollateral", () => Promise<unknown>>;
    expect(await wallet.getCollateral()).toBeUndefined();
    expect(await wallet.getUtxos()).toBeUndefined();
  });
});
