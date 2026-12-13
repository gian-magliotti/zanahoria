// Extensions like Lace keep offering funds that a recent transaction already spent,
// for minutes, and Cardano rejects whatever is built with them (BadInputsUTxO).
// The wallet says which addresses are its own; the chain says what is in them.
import { bech32Encode } from "./address";

interface Ref {
  txHash: string;
  outputIndex: number;
}
interface Read extends Ref {
  address: string;
}
interface Wallet {
  getUtxos?(...args: unknown[]): Promise<readonly unknown[] | null | undefined>;
  getCollateral?(...args: unknown[]): Promise<readonly unknown[] | null | undefined>;
  getChangeAddress?(): Promise<string>;
}

const keyOf = (r: Ref) => `${r.txHash}#${r.outputIndex}`;
/** By then the provider and the wallet know; and a transaction that never got in gives its funds back. */
const REMEMBERED_MS = 10 * 60_000;

const KEY = "carrot:spent-funds";

/** What this tab spent, also after a reload: the provider's nodes can be a moment behind too. */
export class SpentFunds {
  private readonly at: Map<string, number>;
  constructor(private readonly now: () => number = Date.now) {
    let saved: [string, number][] = [];
    try {
      saved = JSON.parse(sessionStorage.getItem(KEY) ?? "[]") as [string, number][];
    } catch {
      // No storage here (server, tests) or it is off: only this page's memory.
    }
    this.at = new Map(saved.filter(([, at]) => now() - at < REMEMBERED_MS));
  }

  private save(): void {
    try {
      sessionStorage.setItem(KEY, JSON.stringify([...this.at]));
    } catch {
      // Same.
    }
  }

  add(refs: readonly Ref[]): void {
    for (const r of refs) this.at.set(keyOf(r), this.now());
    this.save();
  }
  has(ref: Ref): boolean {
    const at = this.at.get(keyOf(ref));
    return at !== undefined && this.now() - at < REMEMBERED_MS;
  }
  clear(): void {
    this.at.clear();
    this.save();
  }
}

/** More addresses than this would be too many questions: their funds are used as the wallet gives them. */
const MAX_ADDRESSES = 5;

const hexAddress = (hex: string) => {
  const bytes = Uint8Array.from(hex.match(/../g) ?? [], (b) => parseInt(b, 16));
  return bech32Encode((bytes[0]! & 1) === 1 ? "addr" : "addr_test", bytes);
};

export function withFreshFunds<W extends object>(
  wallet: W,
  spent: SpentFunds,
  onChain: (address: string) => Promise<readonly unknown[]>,
  read: (utxo: unknown) => Read,
): W {
  const w = wallet as Wallet;

  async function getUtxos(...args: unknown[]) {
    const own = (await w.getUtxos!(...args)) ?? [];
    const unspent = (list: readonly unknown[]) => list.filter((u) => !spent.has(read(u)));
    // Google's wallet has no funds list of its own: this already came from the chain.
    if (own.some((u) => typeof u !== "string")) return unspent(own);
    const mine = own.map(read);
    try {
      const change = await w.getChangeAddress?.();
      const addresses = new Set(mine.map((u) => u.address));
      if (change) addresses.add(/^[0-9a-f]+$/i.test(change) ? hexAddress(change) : change);
      if (addresses.size === 0 || addresses.size > MAX_ADDRESSES) return unspent(own);
      const found = (await Promise.all([...addresses].map((a) => onChain(a)))).flat();
      // Wallets keep their collateral out of the list, so that it isn't spent.
      const offered = new Set(mine.map(keyOf));
      const collateral = (await w.getCollateral?.().catch(() => null)) ?? [];
      const reserved = new Set(collateral.map((u) => keyOf(read(u))).filter((k) => !offered.has(k)));
      return unspent(found).filter((u) => !reserved.has(keyOf(read(u))));
    } catch {
      return unspent(own); // the provider doesn't answer: the wallet's list may still do
    }
  }

  return new Proxy(wallet, {
    get(target, prop) {
      if (prop === "getUtxos" && typeof w.getUtxos === "function") return getUtxos;
      const value = Reflect.get(target, prop, target) as unknown;
      return typeof value === "function" ? (value.bind(target) as unknown) : value;
    },
  });
}
