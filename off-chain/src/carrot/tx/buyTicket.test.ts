import { SETTINGS_TOKEN_NAME, settingsTypedScript } from "@contracts-library/meshjs";
import type { OutputPart, UTxO } from "@meshsdk/core";
import { describe, expect, it, vi } from "vitest";
import {
  ADA_CURRENCY,
  type EventDatum,
  EVENT_TOKEN_NAME,
  LOT_TOKEN_NAME,
  LotContentionError,
  type LotDatum,
  type PlatformConfig,
  PlatformPausedError,
  SoldOutError,
  ValidationError,
} from "zanahoria-shared/domain";

import type { Blueprint } from "../blueprint.js";
import { encodeEventDatum, encodeLotDatum } from "../codec.js";
import { referenceTokenName, userTokenName } from "../formulas.js";
import { BLUEPRINT_CONTRACT, resolveScripts } from "../scripts.js";
import {
  assertKeyAddress,
  buildBuyTicketParts,
  pickAvailableLot,
  withBuyRetry,
} from "./buyTicket.js";

const SAMPLE_V3_CODE = settingsTypedScript({
  seedUtxo: { txHash: "00".repeat(32), outputIndex: 0 },
  proposeAuth: { kind: "key", hash: "11".repeat(28) },
  applyAuth: { kind: "key", hash: "11".repeat(28) },
  applyDelay: 0,
  settingsTokenName: SETTINGS_TOKEN_NAME,
}).code;

const MOCK_BLUEPRINT: Blueprint = {
  validators: BLUEPRINT_CONTRACT.map((s) => ({
    title: s.title,
    compiledCode: SAMPLE_V3_CODE,
    parameters: s.params.map((p) => ({ title: p })),
  })),
};

const SCRIPTS = resolveScripts(MOCK_BLUEPRINT, {
  networkId: 0,
  settings: {
    seedUtxo: { txHash: "aa".repeat(32), outputIndex: 0 },
    authKeyHash: "11".repeat(28),
    applyDelay: 0,
  },
});

const PKH_ORG = "11".repeat(28);
const PKH_BUYER = "22".repeat(28);
const PKH_PLATFORM = "33".repeat(28);
const KEY_ADDR_TEST = "addr_test1vqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqd9tg5t";
const SCRIPT_ADDR_TEST = SCRIPTS.tickets.address;
const POLICY_E = SCRIPTS.eventPolicyFor({ txHash: "cc".repeat(32), outputIndex: 0 }).policyId;
const POLICY_CODE = SCRIPTS.eventPolicyFor({ txHash: "cc".repeat(32), outputIndex: 0 }).code;

const SAMPLE_EVENT: EventDatum = {
  organizer: PKH_ORG,
  eventPolicy: POLICY_E,
  currency: ADA_CURRENCY,
  ticketPrice: 10_000_000n,
  maxResaleSurcharge: 2_000,
  resaleFee: 500,
  maxTickets: 10,
  lotCount: 2,
  vouchersPerTicket: 2,
  vouchers: ["4452494e4b"],
  staff: [],
  eventDate: 1_800_000_000_000,
  distributionDate: 1_800_086_400_000,
  status: "OnSale",
};

const SAMPLE_CONFIG: PlatformConfig = {
  platformPkh: PKH_PLATFORM,
  feeBp: 250,
  feeFixed: 0n,
  resaleFeeBp: 100,
  paused: false,
};

function makeLotUtxo(lot: LotDatum, idx: number): { utxo: UTxO; datum: LotDatum } {
  return {
    datum: lot,
    utxo: {
      input: { txHash: "dd".repeat(32), outputIndex: idx },
      output: {
        address: SCRIPTS.lot.address,
        amount: [
          { unit: "lovelace", quantity: "2000000" },
          { unit: POLICY_E + LOT_TOKEN_NAME, quantity: "1" },
        ],
        plutusData: encodeLotDatum(lot).cbor,
      },
    },
  };
}

describe("buyTicket tx builder (L3.8)", () => {
  it("picks randomly among available lots, computes n = first + sold, and throws SoldOutError when full", () => {
    const fullLot = makeLotUtxo({ eventPolicy: POLICY_E, first: 1, last: 3, sold: 3 }, 0);
    const openLotA = makeLotUtxo({ eventPolicy: POLICY_E, first: 4, last: 6, sold: 1 }, 1);
    const openLotB = makeLotUtxo({ eventPolicy: POLICY_E, first: 7, last: 9, sold: 0 }, 2);

    const pickedFirst = pickAvailableLot([fullLot, openLotA, openLotB], POLICY_E, () => 0);
    expect(pickedFirst.datum.first).toBe(4);
    expect(pickedFirst.nextNumber).toBe(5); // first(4) + sold(1)

    const pickedSecond = pickAvailableLot([fullLot, openLotA, openLotB], POLICY_E, () => 0.99);
    expect(pickedSecond.datum.first).toBe(7);
    expect(pickedSecond.nextNumber).toBe(7); // first(7) + sold(0)

    expect(() => pickAvailableLot([fullLot], POLICY_E)).toThrow(SoldOutError);
  });

  it("rejects script addresses and wrong networkId for buyer (X-11, X-15, EC-L3-19)", () => {
    expect(() => assertKeyAddress(KEY_ADDR_TEST, 0)).not.toThrow();
    expect(() => assertKeyAddress(SCRIPT_ADDR_TEST, 0)).toThrow(ValidationError);
    expect(() => assertKeyAddress(KEY_ADDR_TEST, 1)).toThrow(ValidationError);
  });

  it("rejects buying while platform is paused", () => {
    const lot = makeLotUtxo({ eventPolicy: POLICY_E, first: 1, last: 5, sold: 0 }, 0);
    const eventUtxo: UTxO = {
      input: { txHash: "ee".repeat(32), outputIndex: 0 },
      output: {
        address: SCRIPTS.event.address,
        amount: [
          { unit: "lovelace", quantity: "2000000" },
          { unit: POLICY_E + EVENT_TOKEN_NAME, quantity: "1" },
        ],
        plutusData: encodeEventDatum(SAMPLE_EVENT).cbor,
      },
    };
    const settingsUtxo: UTxO = {
      input: { txHash: "ff".repeat(32), outputIndex: 0 },
      output: {
        address: SCRIPTS.settingsRef.address,
        amount: [
          { unit: "lovelace", quantity: "2000000" },
          { unit: SCRIPTS.settingsRef.policyId + SCRIPTS.settingsRef.tokenName, quantity: "1" },
        ],
        plutusData: "d87980",
      },
    };

    expect(() =>
      buildBuyTicketParts({
        event: SAMPLE_EVENT,
        eventUtxo,
        settingsUtxo,
        lot: lot.datum,
        lotUtxo: lot.utxo,
        config: { ...SAMPLE_CONFIG, paused: true },
        buyer: { pkh: PKH_BUYER, address: KEY_ADDR_TEST },
        platformAddress: KEY_ADDR_TEST,
        scripts: SCRIPTS,
        eventPolicyCode: POLICY_CODE,
      }),
    ).toThrow(PlatformPausedError);
  });

  it("builds lot continuation, ticket 222+vouchers, reference 100, escrow, and platform fee outputs", () => {
    const lot = makeLotUtxo({ eventPolicy: POLICY_E, first: 1, last: 5, sold: 2 }, 0);
    const eventUtxo: UTxO = {
      input: { txHash: "ee".repeat(32), outputIndex: 0 },
      output: {
        address: SCRIPTS.event.address,
        amount: [
          { unit: "lovelace", quantity: "2000000" },
          { unit: POLICY_E + EVENT_TOKEN_NAME, quantity: "1" },
        ],
        plutusData: encodeEventDatum(SAMPLE_EVENT).cbor,
      },
    };
    const settingsUtxo: UTxO = {
      input: { txHash: "ff".repeat(32), outputIndex: 0 },
      output: {
        address: SCRIPTS.settingsRef.address,
        amount: [
          { unit: "lovelace", quantity: "2000000" },
          { unit: SCRIPTS.settingsRef.policyId + SCRIPTS.settingsRef.tokenName, quantity: "1" },
        ],
        plutusData: "d87980",
      },
    };

    const res = buildBuyTicketParts({
      event: SAMPLE_EVENT,
      eventUtxo,
      settingsUtxo,
      lot: lot.datum,
      lotUtxo: lot.utxo,
      config: SAMPLE_CONFIG,
      buyer: { pkh: PKH_BUYER, address: KEY_ADDR_TEST },
      platformAddress: KEY_ADDR_TEST,
      scripts: SCRIPTS,
      eventPolicyCode: POLICY_CODE,
    });

    expect(res.number).toBe(3);
    expect(res.quote.managementCost).toBe(
      res.quote.breakdown.platformFee +
        res.quote.breakdown.feePadding +
        res.quote.breakdown.ticketMinUtxo +
        res.quote.breakdown.referenceMinUtxo,
    );

    const outputs = res.parts.filter((p): p is OutputPart => p.kind === "output");
    // lot continuation + ticket + reference + escrow + platform fee = 5 outputs
    expect(outputs).toHaveLength(5);
    expect(outputs[0]!.output.address).toBe(SCRIPTS.lot.address);
    expect(outputs[1]!.output.address).toBe(SCRIPTS.tickets.address);
    expect(outputs[1]!.output.amount.multiasset?.[POLICY_E]?.[userTokenName(3)]).toBe("1");
    // L2.12: the round of ["DRINK"] with 2 per ticket gives ticket 3 two DRINK.
    expect(outputs[1]!.output.amount.multiasset?.[POLICY_E]?.["564f55434845525f4452494e4b"]).toBe("2");
    expect(outputs[2]!.output.address).toBe(SCRIPTS.ticketReference.address);
    expect(outputs[2]!.output.amount.multiasset?.[POLICY_E]?.[referenceTokenName(3)]).toBe("1");
    expect(outputs[3]!.output.address).toBe(SCRIPTS.escrow.address);
    expect(outputs[4]!.output.address).toBe(KEY_ADDR_TEST);
  });

  it("retries contention errors up to maxAttempts and throws LotContentionError when exhausted (X-7)", async () => {
    let calls = 0;
    const result = await withBuyRetry(
      POLICY_E,
      async () => {
        calls += 1;
        if (calls < 3) throw new Error("Unknown transaction input (already spent)");
        return "ok";
      },
      { maxAttempts: 4 },
    );
    expect(result).toBe("ok");
    expect(calls).toBe(3);

    const alwaysContended = vi.fn(async () => {
      throw new Error("BadInputsUTxO");
    });
    await expect(
      withBuyRetry(POLICY_E, alwaysContended, { maxAttempts: 2 }),
    ).rejects.toThrow(LotContentionError);
    expect(alwaysContended).toHaveBeenCalledTimes(2);

    // Terminal errors (SoldOutError) are never retried
    const soldOut = vi.fn(async () => {
      throw new SoldOutError(POLICY_E);
    });
    await expect(withBuyRetry(POLICY_E, soldOut, { maxAttempts: 3 })).rejects.toThrow(
      SoldOutError,
    );
    expect(soldOut).toHaveBeenCalledTimes(1);
  });
});
