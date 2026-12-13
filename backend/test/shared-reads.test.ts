import { describe, expect, it, vi } from "vitest";
import { honest } from "../src/chain/honest-provider.js";
import { SharedReads, SharingTime } from "../src/chain/shared-reads.js";

describe("shared reads", () => {
  function setup(max?: number) {
    let t = 1_000;
    const sharing = new SharingTime(() => t);
    const reads = new SharedReads<number>(sharing.ms, () => t, max);
    let n = 0;
    const read = vi.fn(async () => ++n);
    return { sharing, reads, read, pass: (ms: number) => void (t += ms) };
  }

  it("asks once for everyone who comes together or right after", async () => {
    const { reads, read, pass } = setup();
    expect(await Promise.all([reads.get("a", read), reads.get("a", read)])).toEqual([1, 1]);
    pass(14_000);
    expect(await reads.get("a", read)).toBe(1);
    expect(await reads.get("b", read)).toBe(2);
    pass(1_000);
    expect(await reads.get("a", read)).toBe(3);
  });

  it("reads again soon after someone sends a transaction", async () => {
    const { sharing, reads, read, pass } = setup();
    await reads.get("a", read);
    sharing.sent();
    pass(2_000);
    expect(await reads.get("a", read)).toBe(2);
    pass(180_000);
    await reads.get("a", read);
    pass(14_000);
    expect(await reads.get("a", read)).toBe(3);
  });

  it("a refresh always reads, and the others get it", async () => {
    const { reads, read } = setup();
    await reads.get("a", read);
    expect(await reads.refresh("a", read)).toBe(2);
    expect(await reads.get("a", read)).toBe(2);
  });

  it("doesn't share failures, and forgets the oldest reads", async () => {
    const { reads, read } = setup(2);
    await expect(reads.get("a", () => Promise.reject(new Error("down")))).rejects.toThrow("down");
    expect(await reads.get("a", read)).toBe(1);
    await reads.get("b", read);
    await reads.get("c", read);
    expect(await reads.get("a", read)).toBe(4);
  });
});

it.each(["koios", "blockfrost"])("says that %s failed instead of answering that there is nothing", async (kind) => {
  const { createBlockfrostProvider, createCarrotProvider } = await import("zanahoria-off-chain");
  const real = kind === "koios" ? createCarrotProvider({ kind, network: "preprod", token: "" }) : createBlockfrostProvider("http://x");
  const answer = vi.fn();
  (real as unknown as { _axiosInstance: { defaults: { adapter: unknown } } })._axiosInstance.defaults.adapter = answer;
  const provider = honest(real);

  answer.mockImplementation(async (config) => ({ data: [], status: 200, statusText: "", headers: {}, config }));
  expect(await provider.fetchAddressUTxOs("addr_test1abc")).toEqual([]); // really empty
  answer.mockImplementation(async (config) => Promise.reject(Object.assign(new Error("429"), { config })));
  await expect(provider.fetchAddressUTxOs("addr_test1abc")).rejects.toMatchObject({ status: 503 });
  // Blockfrost's answer for an address nobody used yet.
  answer.mockImplementation(async (config) => Promise.reject(Object.assign(new Error("404"), { config, response: { status: 404 } })));
  expect(await provider.fetchAddressUTxOs("addr_test1abc")).toEqual([]);
  answer.mockImplementation(async (config) => ({ data: [], status: 200, statusText: "", headers: {}, config }));
  expect(await provider.fetchAddressUTxOs("addr_test1abc")).toEqual([]);
});
