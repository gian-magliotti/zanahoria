import { SETTINGS_TOKEN_NAME, settingsTypedScript } from "@contracts-library/meshjs";
import type { UTxO } from "@meshsdk/core";
import { describe, expect, it } from "vitest";
import {
  ADA_CURRENCY,
  EVENT_TOKEN_NAME,
  type EventDatum,
  InvalidEventStateError,
} from "zanahoria-shared/domain";

import type { Blueprint } from "../blueprint.js";
import { encodeEscrowDatum, encodeEventDatum } from "../codec.js";
import { BLUEPRINT_CONTRACT, resolveScripts } from "../scripts.js";
import { buildReleaseBatchParts, planBatches } from "./release.js";

const SAMPLE_V3_CODE = settingsTypedScript({
  seedUtxo: { txHash: "00".repeat(32), outputIndex: 0 },
  proposeAuth: { kind: "key", hash: "11".repeat(28) },
  applyAuth: { kind: "key", hash: "11".repeat(28) },
  applyDelay: 0,
  settingsTokenName: SETTINGS_TOKEN_NAME,
}).code;

const SCRIPTS = resolveScripts(
  {
    validators: BLUEPRINT_CONTRACT.map((s) => ({
      title: s.title,
      compiledCode: SAMPLE_V3_CODE,
      parameters: s.params.map((p) => ({ title: p })),
    })),
  } satisfies Blueprint,
  {
    networkId: 0,
    settings: {
      seedUtxo: { txHash: "aa".repeat(32), outputIndex: 0 },
      authKeyHash: "11".repeat(28),
      applyDelay: 0,
    },
  },
);

const PKH_ORG = "11".repeat(28);
const PKH_STAFF_1 = "22".repeat(28);
const PKH_STAFF_2 = "33".repeat(28);
const PKH_BUYER = "44".repeat(28);
const POLICY_E = "aa".repeat(28);
const OTHER_POLICY = "bb".repeat(28);

const DIST_EVENT: EventDatum = {
  organizer: PKH_ORG,
  eventPolicy: POLICY_E,
  currency: ADA_CURRENCY,
  ticketPrice: 10_000_000n,
  maxResaleSurcharge: 2_000,
  resaleFee: 500,
  maxTickets: 100,
  lotCount: 10,
  vouchersPerTicket: 1,
  vouchers: ["4452494e4b"],
  staff: [
    { pkh: PKH_STAFF_1, payment: { kind: "Percentage", bp: 2_000 }, active: true },
    { pkh: PKH_STAFF_2, payment: { kind: "Percentage", bp: 1_000 }, active: false }, // absent -> organizer
  ],
  eventDate: 1_800_000_000_000,
  distributionDate: 1_800_086_400_000,
  status: "Distributing",
};

function makeEscrowUtxo(policy: string, idx: number, lovelace: bigint, extraToken = false): UTxO {
  const amount = [{ unit: "lovelace", quantity: lovelace.toString() }];
  if (extraToken) amount.push({ unit: policy + "cafe", quantity: "1" });
  return {
    input: { txHash: "dd".repeat(32), outputIndex: idx },
    output: {
      address: SCRIPTS.escrow.address,
      amount,
      plutusData: encodeEscrowDatum({
        eventPolicy: policy,
        buyer: PKH_BUYER,
        number: idx + 1,
        amount: lovelace,
      }).cbor,
    },
  };
}

describe("escrow release batches (L3.12)", () => {
  it("groups by event, discards garbage/token UTxOs, splits 45 UTxOs into 2 batches, and computes exact §8 shares + padding", () => {
    const valid45 = Array.from({ length: 45 }, (_, i) =>
      makeEscrowUtxo(POLICY_E, i, 10_000_000n),
    );
    const otherEvent = makeEscrowUtxo(OTHER_POLICY, 99, 10_000_000n);
    const withToken = makeEscrowUtxo(POLICY_E, 100, 10_000_000n, true);
    const badDatum: UTxO = {
      input: { txHash: "ee".repeat(32), outputIndex: 0 },
      output: {
        address: SCRIPTS.escrow.address,
        amount: [{ unit: "lovelace", quantity: "10000000" }],
        plutusData: "deadbeef",
      },
    };

    const batches = planBatches(
      [...valid45, otherEvent, withToken, badDatum],
      DIST_EVENT,
      1_000_000n,
      40,
    );

    expect(batches).toHaveLength(2);
    expect(batches[0]!.utxos).toHaveLength(40);
    expect(batches[1]!.utxos).toHaveLength(5);

    const totalStaff1 = batches.reduce(
      (acc, b) => acc + (b.aggregatedByPkh.get(PKH_STAFF_1) ?? 0n),
      0n,
    );
    const totalOrg = batches.reduce(
      (acc, b) => acc + (b.aggregatedByPkh.get(PKH_ORG) ?? 0n),
      0n,
    );
    // 45 * 10 ADA = 450 ADA -> staff1 (20%) = 90 ADA, organizer (80% incl. absent 10%) = 360 ADA
    expect(totalStaff1).toBe(90_000_000n);
    expect(totalOrg).toBe(360_000_000n);
    // Absent staff gets nothing
    expect(batches[0]!.aggregatedByPkh.get(PKH_STAFF_2)).toBeUndefined();

    // Small batch padding check: 1 UTxO of 2 ADA -> staff1 20% = 400_000 < 1_000_000 -> padding 600_000
    const smallBatches = planBatches(
      [makeEscrowUtxo(POLICY_E, 0, 2_000_000n)],
      DIST_EVENT,
      1_000_000n,
      40,
    );
    expect(smallBatches[0]!.paddingByPkh.get(PKH_STAFF_1)).toBe(600_000n);
    expect(smallBatches[0]!.totalPadding).toBe(600_000n);
  });

  it("builds withdraw-zero Release parts and rejects non-Distributing events", () => {
    const eventUtxo: UTxO = {
      input: { txHash: "ff".repeat(32), outputIndex: 0 },
      output: {
        address: SCRIPTS.event.address,
        amount: [
          { unit: "lovelace", quantity: "2000000" },
          { unit: POLICY_E + EVENT_TOKEN_NAME, quantity: "1" },
        ],
        plutusData: encodeEventDatum(DIST_EVENT).cbor,
      },
    };
    const [batch] = planBatches(
      [makeEscrowUtxo(POLICY_E, 0, 10_000_000n)],
      DIST_EVENT,
    );

    const res = buildReleaseBatchParts({
      event: DIST_EVENT,
      eventUtxo,
      batch: batch!,
      scripts: SCRIPTS,
    });
    // Contains spend + withdrawal (from authorizationParts) + referenceInput + 2 payout outputs
    expect(res.parts.some((p) => "kind" in p && p.kind === "withdrawal")).toBe(true);
    expect(res.parts.filter((p) => "kind" in p && p.kind === "output")).toHaveLength(2);

    expect(() =>
      buildReleaseBatchParts({
        event: { ...DIST_EVENT, status: "OnSale" },
        eventUtxo,
        batch: batch!,
        scripts: SCRIPTS,
      }),
    ).toThrow(InvalidEventStateError);
  });
});
