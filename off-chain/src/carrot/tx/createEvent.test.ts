import { SETTINGS_TOKEN_NAME, settingsTypedScript } from "@contracts-library/meshjs";
import type { OutputPart } from "@meshsdk/core";
import { describe, expect, it } from "vitest";
import {
  ADA_CURRENCY,
  type CreateEventInput,
  EVENT_TOKEN_NAME,
  LOT_TOKEN_NAME,
  ValidationError,
} from "zanahoria-shared/domain";

import type { Blueprint } from "../blueprint.js";
import { BLUEPRINT_CONTRACT, resolveScripts } from "../scripts.js";
import {
  buildCreateEventParts,
  type SeedCandidate,
  selectEventSeed,
} from "./createEvent.js";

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
const PKH_STAFF = "22".repeat(28);

function validInput(): CreateEventInput {
  return {
    organizer: PKH_ORG,
    currency: ADA_CURRENCY,
    ticketPrice: 10_000_000n,
    maxResaleSurcharge: 2_000,
    resaleFee: 500,
    maxTickets: 25,
    lotCount: 10,
    vouchersPerTicket: 2,
    staff: [{ pkh: PKH_STAFF, payment: { kind: "Percentage", bp: 1_500 } }],
    eventDate: 1_800_000_000_000,
    distributionDate: 1_800_086_400_000,
  };
}

describe("createEvent tx builder (L3.7)", () => {
  it("selects an ADA-only UTxO that is not the collateral UTxO (EC-L3-13)", () => {
    const tokenUtxo: SeedCandidate = {
      txHash: "11".repeat(32),
      outputIndex: 0,
      value: { lovelace: 5_000_000n, ["aa".repeat(28) + "cafe"]: 1n },
    };
    const collateralUtxo: SeedCandidate = {
      txHash: "22".repeat(32),
      outputIndex: 0,
      value: { lovelace: 5_000_000n },
    };
    const goodAdaUtxo: SeedCandidate = {
      txHash: "33".repeat(32),
      outputIndex: 1,
      value: { lovelace: 20_000_000n },
    };

    const chosen = selectEventSeed([tokenUtxo, collateralUtxo, goodAdaUtxo], [
      { txHash: collateralUtxo.txHash, outputIndex: collateralUtxo.outputIndex },
    ]);
    expect(chosen.txHash).toBe(goodAdaUtxo.txHash);
    expect(chosen.outputIndex).toBe(1);

    // The collateral is better than nothing
    expect(
      selectEventSeed([tokenUtxo, collateralUtxo], [
        { txHash: collateralUtxo.txHash, outputIndex: collateralUtxo.outputIndex },
      ]),
    ).toBe(collateralUtxo);
    expect(() => selectEventSeed([tokenUtxo])).toThrow(ValidationError);
  });

  it("validates CreateEventInput via Zod before building parts", () => {
    const seed = {
      txHash: "33".repeat(32),
      outputIndex: 0,
      address: "addr_test1vqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqd9tg5t",
      value: { lovelace: 50_000_000n },
    };

    expect(() =>
      buildCreateEventParts({
        input: { ...validInput(), ticketPrice: 1_000_000n }, // < 2 ADA
        seed,
        scripts: SCRIPTS,
        validUntil: 1_799_999_000_000,
      }),
    ).toThrow(ValidationError);
  });

  it("builds Event output and K Lot outputs in exact range order", () => {
    const seed = {
      txHash: "33".repeat(32),
      outputIndex: 0,
      address: "addr_test1vqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqd9tg5t",
      value: { lovelace: 50_000_000n },
    };

    const built = buildCreateEventParts({
      input: validInput(),
      seed,
      scripts: SCRIPTS,
      validUntil: 1_799_999_000_000,
    });

    expect(built.eventPolicy).toMatch(/^[0-9a-f]{56}$/);
    expect(built.lotDatums).toHaveLength(10);
    // Ranges cover 1..25 in strict order without gaps
    expect(built.lotDatums[0]).toEqual({
      eventPolicy: built.eventPolicy,
      first: 1,
      last: 3,
      sold: 0,
    });
    expect(built.lotDatums[9]).toEqual({
      eventPolicy: built.eventPolicy,
      first: 24,
      last: 25,
      sold: 0,
    });
    for (let i = 1; i < built.lotDatums.length; i++) {
      expect(built.lotDatums[i]!.first).toBe(built.lotDatums[i - 1]!.last + 1);
    }

    const outputs = built.parts.filter((p): p is OutputPart => p.kind === "output");
    // 1 event output + 10 lot outputs
    expect(outputs).toHaveLength(11);
    expect(outputs[0]!.output.address).toBe(SCRIPTS.event.address);
    expect(
      outputs[0]!.output.amount.multiasset?.[built.eventPolicy]?.[EVENT_TOKEN_NAME],
    ).toBe("1");
    for (let i = 1; i <= 10; i++) {
      expect(outputs[i]!.output.address).toBe(SCRIPTS.lot.address);
      expect(
        outputs[i]!.output.amount.multiasset?.[built.eventPolicy]?.[LOT_TOKEN_NAME],
      ).toBe("1");
    }
  });
});
