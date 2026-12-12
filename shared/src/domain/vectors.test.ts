import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  CIP68_REFERENCE_LABEL,
  CIP68_USER_LABEL,
  EVENT_TOKEN_NAME,
  LOT_TOKEN_NAME,
  ticketVouchers,
  voucherCodeOf,
  voucherTokenName,
} from "./index.js";

// Cross-component regression: the token-name constants must match the vectors
// the on-chain side asserts (spec/vectors/token-names.json, lib/carrot/cip68.ak).
type Vector = { name: string; value: number | string; hex: string };

const vectors: Vector[] = JSON.parse(
  readFileSync(new URL("../../../spec/vectors/token-names.json", import.meta.url), "utf8"),
).vectors;

const byName = (name: string): Vector => {
  const vector = vectors.find((v) => v.name === name);
  if (!vector) throw new Error(`missing vector ${name}`);
  return vector;
};

const asciiHex = (s: string): string => Buffer.from(s, "ascii").toString("hex");

describe("token names match spec/vectors/token-names.json", () => {
  it("fixed names", () => {
    expect(byName("event_token_name").hex).toBe(EVENT_TOKEN_NAME);
    expect(byName("lot_token_name").hex).toBe(LOT_TOKEN_NAME);
  });

  it.each(vectors.filter((v) => v.name.startsWith("voucher_token_name(")))(
    "$name = VOUCHER_ ++ code",
    (v) => {
      const code = asciiHex(String(v.value));
      expect(voucherTokenName(code)).toBe(v.hex);
      expect(voucherCodeOf(v.hex)).toBe(code);
    },
  );

  it.each(vectors.filter((v) => typeof v.value === "number"))(
    "$name = label ++ ascii(n)",
    (v) => {
      const label = v.name.startsWith("user_") ? CIP68_USER_LABEL : CIP68_REFERENCE_LABEL;
      expect(v.hex).toBe(label + asciiHex(String(v.value)));
    },
  );
});

// The round-robin of spec §7.3 (L2.12), as on-chain lot.Buy computes it.
describe("ticketVouchers", () => {
  const D = asciiHex("DRINK");
  const M = asciiHex("MERCH");
  const F = asciiHex("FOOD");

  it("is empty without codes", () => {
    expect(ticketVouchers([], 0, 5).size).toBe(0);
  });

  it("follows the issue's example: of every 3 tickets, 2 DRINK and 1 MERCH", () => {
    const vouchers = [D, D, M];
    expect([1, 2, 3, 4].map((n) => [...ticketVouchers(vouchers, 1, n)])).toEqual([
      [[D, 1n]],
      [[D, 1n]],
      [[M, 1n]],
      [[D, 1n]],
    ]);
  });

  it("wraps a ticket's window and adds up repeats", () => {
    expect(Object.fromEntries(ticketVouchers([D, M, F], 2, 2))).toEqual({ [F]: 1n, [D]: 1n });
    expect(Object.fromEntries(ticketVouchers([D, M, D], 3, 1))).toEqual({ [D]: 2n, [M]: 1n });
    expect(Object.fromEntries(ticketVouchers([D, M], 5, 2))).toEqual({ [D]: 2n, [M]: 3n });
  });

  it("matches the voucher-by-voucher enumeration", () => {
    const codes = [D, M, F, D];
    for (let perTicket = 0; perTicket <= 9; perTicket++) {
      for (let n = 1; n <= 12; n++) {
        const naive = new Map<string, bigint>();
        for (let i = 0; i < perTicket; i++) {
          const c = codes[((n - 1) * perTicket + i) % codes.length]!;
          naive.set(c, (naive.get(c) ?? 0n) + 1n);
        }
        expect(Object.fromEntries(ticketVouchers(codes, perTicket, n))).toEqual(
          Object.fromEntries(naive),
        );
      }
    }
  });
});
