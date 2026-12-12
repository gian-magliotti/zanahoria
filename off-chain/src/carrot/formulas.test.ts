import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";
import {
  EVENT_TOKEN_NAME,
  LOT_TOKEN_NAME,
  type StaffMember,
  ticketVouchers,
  voucherCodeOf,
  voucherTokenName,
} from "zanahoria-shared/domain";

import {
  defaultLotCount,
  lotRanges,
  maxPrice,
  parseReferenceTokenNumber,
  parseUserTokenNumber,
  platformFee,
  referenceTokenName,
  releaseShares,
  resaleFees,
  userTokenName,
} from "./formulas.js";

const PKH_ORG = "11".repeat(28);
const PKH_STAFF_1 = "22".repeat(28);
const PKH_STAFF_2 = "33".repeat(28);
const PKH_STAFF_3 = "44".repeat(28);

describe("Carrot shared formulas (spec §8, L3.5)", () => {
  it("computes defaultLotCount = min(10, max)", () => {
    expect(defaultLotCount(1)).toBe(1);
    expect(defaultLotCount(5)).toBe(5);
    expect(defaultLotCount(10)).toBe(10);
    expect(defaultLotCount(25)).toBe(10);
    expect(defaultLotCount(1000)).toBe(10);
  });

  it("computes lotRanges for (25, 10), (3, 3), and (1, 1)", () => {
    const r25 = lotRanges(25, 10);
    expect(r25).toHaveLength(10);
    expect(r25.map((r) => r.last - r.first + 1)).toEqual([3, 3, 3, 3, 3, 2, 2, 2, 2, 2]);
    expect(r25[0]).toEqual({ first: 1, last: 3 });
    expect(r25[9]).toEqual({ first: 24, last: 25 });

    expect(lotRanges(3, 3)).toEqual([
      { first: 1, last: 1 },
      { first: 2, last: 2 },
      { first: 3, last: 3 },
    ]);
    expect(lotRanges(1, 1)).toEqual([{ first: 1, last: 1 }]);
  });

  it("computes maxPrice with floor division", () => {
    expect(maxPrice(10_000_000n, 2_000)).toBe(12_000_000n);
    expect(maxPrice(10_000_000n, 0)).toBe(10_000_000n);
    expect(maxPrice(2_000_001n, 333)).toBe(2_066_601n);
  });

  it("matches every vector in spec/vectors/formulas.json", () => {
    const raw = JSON.parse(
      readFileSync(resolve(process.cwd(), "..", "spec", "vectors", "formulas.json"), "utf-8"),
    ) as {
      vectors: {
        name: string;
        formula: string;
        value: Record<string, number>;
        expected: number | [number, number] | [string, number][];
      }[];
    };

    for (const vec of raw.vectors) {
      if (vec.formula === "platform_fee") {
        const got = platformFee(BigInt(vec.value.price!), {
          feeFixed: BigInt(vec.value.fee_fixed!),
          feeBp: vec.value.fee_bp!,
        });
        expect(got, vec.name).toBe(BigInt(vec.expected as number));
      } else if (vec.formula === "resale_fees") {
        const { organizerFee, platformFee } = resaleFees(
          BigInt(vec.value.original_price!),
          vec.value.resale_fee!,
          vec.value.resale_fee_bp!,
        );
        expect([organizerFee, platformFee], vec.name).toEqual(
          (vec.expected as [number, number]).map(BigInt),
        );
      } else if (vec.formula === "ticket_vouchers") {
        // L2.12: [code, quantity] per type, in ascending order of the code bytes.
        const value = vec.value as unknown as {
          vouchers: string[];
          vouchers_per_ticket: number;
          n: number;
        };
        const got = [...ticketVouchers(value.vouchers, value.vouchers_per_ticket, value.n)]
          .sort(([a], [b]) => Buffer.compare(Buffer.from(a, "hex"), Buffer.from(b, "hex")))
          .map(([code, q]) => [code, Number(q)]);
        expect(got, vec.name).toEqual(vec.expected);
      }
    }
  });

  it("computes resaleFees on the original price (D-4)", () => {
    expect(resaleFees(10_000_000n, 500, 100)).toEqual({
      organizerFee: 500_000n,
      platformFee: 100_000n,
    });
    expect(resaleFees(2_000_001n, 333, 0)).toEqual({
      organizerFee: 66_600n,
      platformFee: 0n,
    });
  });

  it("computes releaseShares with absent staff and rounding remainder to organizer (D-3)", () => {
    const staff: StaffMember[] = [
      { pkh: PKH_STAFF_1, payment: { kind: "Percentage", bp: 3_333 }, active: true },
      { pkh: PKH_STAFF_2, payment: { kind: "Percentage", bp: 3_333 }, active: true },
      { pkh: PKH_STAFF_3, payment: { kind: "Percentage", bp: 2_000 }, active: false }, // absent -> organizer
    ];
    const total = 10_000_001n;
    const res = releaseShares(total, staff, PKH_ORG);

    // 10_000_001 * 3333 / 10000 = 3_333_000 (floor)
    expect(res.staffShares).toEqual([
      { pkh: PKH_STAFF_1, amount: 3_333_000n },
      { pkh: PKH_STAFF_2, amount: 3_333_000n },
    ]);
    // Organizer gets remainder: 10_000_001 - 6_666_000 = 3_334_001 (includes absent 20% + rounding)
    expect(res.organizerShare).toBe(3_334_001n);
    const sum =
      res.organizerShare + res.staffShares.reduce((acc, s) => acc + s.amount, 0n);
    expect(sum).toBe(total);
    expect(res.aggregatedByPkh.get(PKH_STAFF_3)).toBeUndefined();
  });

  it("matches every token name vector in spec/vectors/token-names.json (L2.1)", () => {
    const raw = JSON.parse(
      readFileSync(
        resolve(process.cwd(), "..", "spec", "vectors", "token-names.json"),
        "utf-8",
      ),
    ) as { vectors: { name: string; value: number | string; hex: string }[] };

    for (const vec of raw.vectors) {
      if (vec.name.startsWith("user_token_name(")) {
        const n = Number(vec.value);
        expect(userTokenName(n), vec.name).toBe(vec.hex);
        expect(parseUserTokenNumber(vec.hex), vec.name).toBe(n);
      } else if (vec.name.startsWith("reference_token_name(")) {
        const n = Number(vec.value);
        expect(referenceTokenName(n), vec.name).toBe(vec.hex);
        expect(parseReferenceTokenNumber(vec.hex), vec.name).toBe(n);
      } else if (vec.name === "event_token_name") {
        expect(EVENT_TOKEN_NAME).toBe(vec.hex);
      } else if (vec.name === "lot_token_name") {
        expect(LOT_TOKEN_NAME).toBe(vec.hex);
      } else if (vec.name.startsWith("voucher_token_name(")) {
        const code = Buffer.from(String(vec.value), "ascii").toString("hex");
        expect(voucherTokenName(code), vec.name).toBe(vec.hex);
        expect(voucherCodeOf(vec.hex), vec.name).toBe(code);
      }
    }

    // Reject leading zeros and wrong labels (EC-L2-01)
    expect(parseUserTokenNumber("000de140303234")).toBeNull(); // "024"
    expect(parseUserTokenNumber("000de14030")).toBeNull(); // "0"
    expect(parseUserTokenNumber("000643b03234")).toBeNull(); // 100 label
    expect(parseReferenceTokenNumber("000de1403234")).toBeNull(); // 222 label
  });
});
