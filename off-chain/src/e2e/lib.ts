// Helpers for the preprod end-to-end runner (L2.11). Node only, never imported
// by the library: see ./preprod.ts for the scenario and the safety rules.

import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";

import {
  deserializeAddress,
  MeshWallet,
  type NetworkInput,
  output,
  TxBuilder,
  type Utxo,
} from "@meshsdk/core";

import type { ChainProvider } from "../node.js";
import type { CarrotDeployment, OutRef } from "../carrot/deployment.js";
import { excludeReferenceScriptUtxos } from "../carrot/tx/payer.js";
import { mergePartialWitnesses } from "../carrot/tx/tickets.js";
import { waitForTx } from "../node.js";

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Every role of the scenario and the account index it is derived at. */
export const ROLES = {
  deploy: 0,
  organizer: 1,
  buyer1: 2,
  buyer2: 3,
  staff1: 4,
  staff2: 5,
  executor: 6,
} as const;
export type Role = keyof typeof ROLES;

export type RoleWallet = {
  role: Role;
  wallet: MeshWallet;
  address: string;
  pkh: string;
};

/** Derive every role wallet from one mnemonic, one account index each. */
export async function deriveWallets(
  provider: ChainProvider,
  mnemonic: string[],
): Promise<Record<Role, RoleWallet>> {
  const out = {} as Record<Role, RoleWallet>;
  for (const [role, accountIndex] of Object.entries(ROLES) as [Role, number][]) {
    const wallet = new MeshWallet({
      networkId: 0,
      fetcher: provider,
      submitter: provider,
      key: { type: "mnemonic", words: mnemonic },
      accountIndex,
    });
    await wallet.init();
    const address = await wallet.getChangeAddress();
    const { pubKeyHash } = deserializeAddress(address);
    out[role] = { role, wallet, address, pkh: pubKeyHash };
  }
  return out;
}

/**
 * The deploy wallet's UTxOs that must never be spent: every reference script
 * of the deployment, plus the discarded `lot` reference script of the first
 * deploy (it holds a script too, so the `scriptRef` filter covers it anyway).
 */
export function protectedOutRefs(deployment: CarrotDeployment): OutRef[] {
  return [
    ...Object.values(deployment.referenceScripts),
    {
      txHash: "273c9d42ee05df126a0b772aea0635d46815b60e246d0f841cf34f5dbadb0145",
      outputIndex: 1,
    },
  ];
}

const sameRef = (a: OutRef, b: OutRef) =>
  a.txHash === b.txHash && a.outputIndex === b.outputIndex;

/** A deploy-wallet UTxO may pay a tx only when it holds no script and is not protected. */
function isSpendableDeployUtxo(
  u: { txHash: string; outputIndex: number; script?: unknown; scriptRef?: unknown },
  protectedRefs: readonly OutRef[],
): boolean {
  if (u.script !== undefined || u.scriptRef !== undefined) return false;
  return !protectedRefs.some((p) => sameRef(p, u));
}

/**
 * Refuse a deploy-wallet tx that spends (or puts up as collateral) a UTxO
 * holding a reference script or a protected out ref.
 */
function assertNoProtectedInputs(
  inputs: readonly Utxo[],
  protectedRefs: readonly OutRef[],
): void {
  for (const u of inputs) {
    if (!isSpendableDeployUtxo(u, protectedRefs)) {
      throw new Error(
        `Refusing to spend protected deploy UTxO ${u.txHash}#${u.outputIndex}`,
      );
    }
  }
}

/**
 * Fund the role wallets from the deploy wallet in one tx, choosing only
 * UTxOs without a reference script. Returns the tx hash.
 */
export async function fundRoles(input: {
  provider: ChainProvider;
  network: NetworkInput;
  deploy: RoleWallet;
  deployment: CarrotDeployment;
  payments: { address: string; lovelace: bigint; count?: number }[];
}): Promise<string> {
  const protectedRefs = protectedOutRefs(input.deployment);
  const utxos = excludeReferenceScriptUtxos(
    await input.provider.fetchAddressUTxOs(input.deploy.address),
    protectedRefs,
  );
  const parts = input.payments.flatMap((p) =>
    Array.from({ length: p.count ?? 1 }, () =>
      output({ address: p.address, value: { lovelace: p.lovelace } }),
    ),
  );
  const built = await new TxBuilder({
    network: input.network,
    provider: input.provider,
  }).build(parts, {
    payer: { changeAddress: input.deploy.address, utxos },
    canSelect: (u) => isSpendableDeployUtxo(u, protectedRefs),
  });
  const spending = [...built.inputs, ...(built.collateral?.inputs ?? [])];
  assertNoProtectedInputs(spending, protectedRefs);
  for (const selected of spending) {
    if (!utxos.some(({ input: candidate }) => sameRef(candidate, selected))) {
      throw new Error(`Unexpected deploy UTxO ${selected.txHash}#${selected.outputIndex}`);
    }
  }
  const signed = await input.deploy.wallet.signTx(built.tx, true);
  return input.provider.submitTx(signed);
}

/** Sign an unsigned tx with every given wallet (each adds its witness) and submit it. */
export async function signAndSubmit(
  provider: ChainProvider,
  unsignedTxHex: string,
  signers: readonly RoleWallet[],
): Promise<string> {
  const witnesses: string[] = [];
  for (const s of signers) {
    witnesses.push(await s.wallet.signTx(unsignedTxHex, true, false));
  }
  const signed = await mergePartialWitnesses(unsignedTxHex, witnesses);
  return withBackoff(() => provider.submitTx(signed));
}

/** Retry on rate limiting (HTTP 429) and transient network errors. */
export async function withBackoff<T>(fn: () => Promise<T>, attempts = 6): Promise<T> {
  let delay = 2_000;
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (err) {
      let detail = "";
      try {
        detail = JSON.stringify(err ?? "", (_k, v) => (typeof v === "bigint" ? v.toString() : v));
      } catch {
        // circular error objects: the message is enough
      }
      const msg = String((err as Error)?.message ?? err) + detail;
      const transient = /\b(429|502|503|504)\b|rate.?limit|too many requests|ECONNRESET|ETIMEDOUT|socket hang up|fetch failed/i.test(
        msg,
      );
      if (!transient || i >= attempts) throw err;
      console.warn(`  (transient error, retrying in ${delay / 1000}s: ${msg.slice(0, 120)})`);
      await sleep(delay);
      delay *= 2;
    }
  }
}

export async function confirm(provider: ChainProvider, txHash: string, address?: string) {
  await waitForTx(provider, txHash, address, 400_000);
}

export type ExUnitsRow = { purpose: string; mem: number; steps: number; fee?: string };

/**
 * Real execution units of a confirmed tx, from Koios `tx_info`
 * (`plutus_contracts[].input.redeemer`).
 */
export async function fetchExUnits(
  txHash: string,
  token: string,
): Promise<{ fee: number; size: number; redeemers: ExUnitsRow[] }> {
  const res = await withBackoff(async () => {
    const r = await fetch("https://preprod.koios.rest/api/v1/tx_info", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ _tx_hashes: [txHash], _scripts: true }),
    });
    if (!r.ok) throw new Error(`Koios tx_info ${r.status}`);
    return (await r.json()) as {
      fee: string;
      tx_size: number;
      plutus_contracts?: {
        script_hash?: string;
        input?: { redeemer?: { purpose: string; fee: string; unit: { mem: number; steps: number } } };
      }[];
    }[];
  });
  const tx = res[0];
  if (!tx) throw new Error(`tx ${txHash} not in Koios tx_info`);
  return {
    fee: Number(tx.fee),
    size: tx.tx_size,
    redeemers: (tx.plutus_contracts ?? []).flatMap((c) =>
      c.input?.redeemer
        ? [
            {
              purpose: `${c.input.redeemer.purpose}:${(c.script_hash ?? "").slice(0, 8)}`,
              mem: Number(c.input.redeemer.unit.mem),
              steps: Number(c.input.redeemer.unit.steps),
              fee: c.input.redeemer.fee,
            },
          ]
        : [],
    ),
  };
}

/** Persistent run state: which steps are done, their tx hashes and measurements. */
export class RunState {
  data: {
    steps: Record<string, { txHash?: string; at: string; [k: string]: unknown }>;
    vars: Record<string, unknown>;
  };

  constructor(private readonly path: string) {
    this.data = existsSync(path)
      ? JSON.parse(readFileSync(path, "utf-8"))
      : { steps: {}, vars: {} };
  }

  done(step: string): boolean {
    return step in this.data.steps;
  }

  get<T>(key: string): T | undefined {
    return this.data.vars[key] as T | undefined;
  }

  set(key: string, value: unknown): void {
    this.data.vars[key] = value;
    this.save();
  }

  record(step: string, info: { txHash?: string; [k: string]: unknown }): void {
    this.data.steps[step] = { ...info, at: new Date().toISOString() };
    this.save();
  }

  private save(): void {
    const tmp = `${this.path}.${process.pid}.tmp`;
    writeFileSync(
      tmp,
      `${JSON.stringify(this.data, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2)}\n`,
    );
    renameSync(tmp, this.path);
  }
}
