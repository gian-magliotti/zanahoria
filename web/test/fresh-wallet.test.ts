// H-02: Lace offers funds that were already spent, and Cardano rejected the next transaction.
import { expect, it, vi } from "vitest";
import { SpentFunds, withFreshFunds } from "@/lib/fresh-wallet";

const ADDRESS = "addr_test1mine";
const at = (txHash: string, address = ADDRESS) => ({ txHash, outputIndex: 0, address });
/** Wallets give CBOR text, the chain gives objects. */
const read = (u: unknown) => (typeof u === "string" ? at(u) : (u as ReturnType<typeof at>));
const names = (list: readonly unknown[]) => list.map((u) => read(u).txHash);

const setup = (wallet: object, chain: () => Promise<unknown[]>) => {
  const spent = new SpentFunds();
  const onChain = vi.fn(chain);
  const w = withFreshFunds(wallet, spent, onChain, read) as { getUtxos(): Promise<unknown[]> };
  return { spent, onChain, w };
};

it("uses what is on the chain, not the wallet's old list", async () => {
  const { w, onChain } = setup({ getUtxos: async () => ["old"] }, async () => [at("change")]);
  expect(names(await w.getUtxos())).toEqual(["change"]);
  expect(onChain).toHaveBeenCalledWith(ADDRESS);
});

it("never offers what this tab just spent, even if the chain is a moment behind", async () => {
  const { w, spent } = setup({ getUtxos: async () => ["old", "other"] }, async () => [at("old"), at("other")]);
  spent.add([at("old")]);
  expect(names(await w.getUtxos())).toEqual(["other"]);
});

it("falls back to the wallet's list, without the spent ones, when the chain doesn't answer", async () => {
  const { w, spent } = setup({ getUtxos: async () => ["old", "other"] }, () => Promise.reject(new Error("down")));
  spent.add([at("old")]);
  expect(names(await w.getUtxos())).toEqual(["other"]);
});

it("leaves alone the collateral the wallet keeps apart", async () => {
  const { w } = setup({ getUtxos: async () => ["a"], getCollateral: async () => ["coll"] }, async () => [at("a"), at("coll")]);
  expect(names(await w.getUtxos())).toEqual(["a"]);
});

it("forgets what it spent after a while: that transaction may never have got in", () => {
  let now = 0;
  const spent = new SpentFunds(() => now);
  spent.add([at("a")]);
  expect(spent.has(at("a"))).toBe(true);
  now = 11 * 60_000;
  expect(spent.has(at("a"))).toBe(false);
});
