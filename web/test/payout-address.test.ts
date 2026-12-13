// Payments go to the address the person's wallet shows, never to someone else's.
import { beforeEach, expect, it, vi } from "vitest";

const ask = vi.hoisted(() => vi.fn<(pkh: string) => Promise<string | null>>());
vi.mock("@/lib/api", async (original) => ({ ...(await original<object>()), http: { payoutAddress: ask } }));

import { bech32Encode, readAddress } from "@/lib/address";
import { payoutAddress } from "@/lib/payout-address";

const key = (byte: number) => byte.toString(16).padStart(2, "0").repeat(28);
const wallet = (byte: number) => bech32Encode("addr_test", Uint8Array.from([0x00, ...Array(28).fill(byte), ...Array(28).fill(9)]));

beforeEach(() => {
  ask.mockReset();
});

it("uses the address they signed in with, and asks once", async () => {
  ask.mockResolvedValue(wallet(1));
  expect(await payoutAddress(key(1), 0)).toBe(wallet(1));
  expect(await payoutAddress(key(1), 0)).toBe(wallet(1));
  expect(ask).toHaveBeenCalledTimes(1);
});

it.each([
  ["they never signed in", null],
  ["the answer is someone else's address", wallet(7)],
])("uses the address of the key alone when %s", async (_why, answer) => {
  ask.mockResolvedValue(answer);
  const address = await payoutAddress(key(2), 0);
  expect(address).not.toBe(answer);
  expect(readAddress(address)).toEqual({ networkId: 0, paymentKeyHash: key(2) });
});

it("fails instead of guessing when the API is down", async () => {
  ask.mockImplementation(async () => {
    throw new Error("down");
  });
  const failed = await payoutAddress(key(3), 0).catch((e: Error) => e.message);
  expect(failed).toBe("down");
});
