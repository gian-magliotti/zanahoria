import { describe, expect, it } from "vitest";
import {
  checkInRequest,
  decodeVoucherLabel,
  encodeVoucherCode,
  parseRedeemCode,
  redeemCode,
  registerEventRequest,
  ticketParams,
  verifyRequest,
} from "./index.js";
import { fromWire, toWire } from "./json.js";

describe("api schemas", () => {
  it("rejects unknown fields (strict bodies)", () => {
    expect(checkInRequest.safeParse({ qr: "x".repeat(20), extra: 1 }).success).toBe(false);
  });
  it("coerces the ticket number from the path", () => {
    expect(ticketParams.parse({ policy: "a".repeat(56), number: "7" }).number).toBe(7);
  });
  it("defaults loginType to extension and lowercases hex", () => {
    const v = verifyRequest.parse({ address: "addr_test1qxyz12345", nonce: "n".repeat(32), signature: "ABCD", key: "EF01" });
    expect(v).toMatchObject({ loginType: "extension", signature: "abcd", key: "ef01" });
  });
  it("validates event metadata", () => {
    expect(registerEventRequest.safeParse({ eventPolicy: "a".repeat(56), name: "" }).success).toBe(false);
    expect(registerEventRequest.safeParse({ eventPolicy: "a".repeat(56), name: "Fiesta" }).success).toBe(true);
  });
  it("encodes/decodes voucher labels and typed redeem QR codes (L2.12)", () => {
    const hex = encodeVoucherCode("DRINK");
    expect(hex).toBe("4452494e4b");
    expect(decodeVoucherLabel(hex)).toBe("DRINK");
    expect(parseRedeemCode(redeemCode(2, "eyJhYmMi", hex))).toEqual({
      amount: 2,
      voucherCode: hex,
      ticketQr: "eyJhYmMi",
    });
    expect(parseRedeemCode(redeemCode(1, "eyJhYmMi"))).toEqual({
      amount: 1,
      voucherCode: null,
      ticketQr: "eyJhYmMi",
    });
  });
});

describe("bigint wire format", () => {
  it("round-trips nested bigints", () => {
    const v = { a: 1n, b: [2n, { c: 3n }], d: "4" };
    expect(fromWire(toWire(v))).toEqual(v);
  });
});
