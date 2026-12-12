import { SETTINGS_TOKEN_NAME, settingsTypedScript } from "@contracts-library/meshjs";
import {
  type GuardPart,
  type MintPart,
  type OutputPart,
  toMeshUtxo,
  type UTxO,
  type ValidityPart,
} from "@meshsdk/core";
import { describe, expect, it } from "vitest";
import {
  ADA_CURRENCY,
  EVENT_TOKEN_NAME,
  type EventDatum,
  InvalidEventStateError,
  LOT_TOKEN_NAME,
  type LotDatum,
  ValidationError,
} from "zanahoria-shared/domain";

import type { Blueprint } from "../blueprint.js";
import { encodeEventDatum, encodeLotDatum } from "../codec.js";
import { BLUEPRINT_CONTRACT, resolveScripts } from "../scripts.js";
import {
  buildCancelEventParts,
  buildCloseLotsParts,
  buildDistributeParts,
  buildMarkAbsentParts,
  buildUpdateVouchersParts,
  MAX_CLOSE_LOTS_PER_TX,
} from "./eventAdmin.js";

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
const PKH_STAFF_1 = "22".repeat(28);
const PKH_STAFF_2 = "33".repeat(28);
const POLICY = SCRIPTS.eventPolicyFor({ txHash: "cc".repeat(32), outputIndex: 0 });
const POLICY_E = POLICY.policyId;

const EVENT_DATE = 1_800_000_000_000;
const DIST_DATE = 1_800_086_400_000;

const BASE_EVENT: EventDatum = {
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
  staff: [
    { pkh: PKH_STAFF_1, payment: { kind: "Percentage", bp: 1_500 }, active: true },
    { pkh: PKH_STAFF_2, payment: { kind: "Percentage", bp: 500 }, active: true },
  ],
  eventDate: EVENT_DATE,
  distributionDate: DIST_DATE,
  status: "OnSale",
};

function makeEventUtxo(ev: EventDatum): UTxO {
  return {
    input: { txHash: "ee".repeat(32), outputIndex: 0 },
    output: {
      address: SCRIPTS.event.address,
      amount: [
        { unit: "lovelace", quantity: "3000000" },
        { unit: POLICY_E + EVENT_TOKEN_NAME, quantity: "1" },
      ],
      plutusData: encodeEventDatum(ev).cbor,
    },
  };
}

function makeLot(lot: LotDatum, idx: number): { utxo: UTxO; datum: LotDatum } {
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

describe("eventAdmin tx builders (L3.9)", () => {
  it("markAbsent updates only the target staff member to active=false, requires organizer, and rejects after distributionDate", () => {
    const res = buildMarkAbsentParts({
      event: BASE_EVENT,
      eventUtxo: makeEventUtxo(BASE_EVENT),
      staffPkh: PKH_STAFF_1,
      scripts: SCRIPTS,
      now: EVENT_DATE + 1_000,
    });

    expect(res.nextEventDatum.staff).toEqual([
      { pkh: PKH_STAFF_1, payment: { kind: "Percentage", bp: 1_500 }, active: false },
      { pkh: PKH_STAFF_2, payment: { kind: "Percentage", bp: 500 }, active: true },
    ]);
    expect(res.parts.some((p) => p.kind === "guard")).toBe(true);

    // Rejects at or after distributionDate
    expect(() =>
      buildMarkAbsentParts({
        event: BASE_EVENT,
        eventUtxo: makeEventUtxo(BASE_EVENT),
        staffPkh: PKH_STAFF_1,
        scripts: SCRIPTS,
        now: DIST_DATE,
      }),
    ).toThrow(InvalidEventStateError);
  });

  it("updateVouchers updates only vouchersPerTicket and rejects negative amount", () => {
    const res = buildUpdateVouchersParts({
      event: BASE_EVENT,
      eventUtxo: makeEventUtxo(BASE_EVENT),
      amount: 5,
      scripts: SCRIPTS,
    });
    expect(res.nextEventDatum.vouchersPerTicket).toBe(5);

    expect(() =>
      buildUpdateVouchersParts({
        event: BASE_EVENT,
        eventUtxo: makeEventUtxo(BASE_EVENT),
        amount: -1,
        scripts: SCRIPTS,
      }),
    ).toThrow(ValidationError);
  });

  it("cancelEvent transitions OnSale -> Cancelled before eventDate and rejects at/after eventDate (D-6)", () => {
    const res = buildCancelEventParts({
      event: BASE_EVENT,
      eventUtxo: makeEventUtxo(BASE_EVENT),
      scripts: SCRIPTS,
      now: EVENT_DATE - 60_000,
    });
    expect(res.nextEventDatum.status).toBe("Cancelled");
    const out = res.parts.find((p): p is OutputPart => p.kind === "output");
    expect(out?.output.address).toBe(SCRIPTS.event.address);

    // D-6: cannot cancel at or after eventDate
    expect(() =>
      buildCancelEventParts({
        event: BASE_EVENT,
        eventUtxo: makeEventUtxo(BASE_EVENT),
        scripts: SCRIPTS,
        now: EVENT_DATE,
      }),
    ).toThrow(InvalidEventStateError);
  });

  it("distribute transitions OnSale -> Distributing at/after distributionDate with no signature and rejects before", () => {
    // Rejects before distributionDate
    expect(() =>
      buildDistributeParts({
        event: BASE_EVENT,
        eventUtxo: makeEventUtxo(BASE_EVENT),
        scripts: SCRIPTS,
        now: DIST_DATE - 1_000,
      }),
    ).toThrow(InvalidEventStateError);

    const res = buildDistributeParts({
      event: BASE_EVENT,
      eventUtxo: makeEventUtxo(BASE_EVENT),
      scripts: SCRIPTS,
      now: DIST_DATE,
    });
    expect(res.nextEventDatum.status).toBe("Distributing");
    // Anyone can call Distribute (no organizer guard)
    expect(res.parts.filter((p): p is GuardPart => p.kind === "guard")).toHaveLength(0);
    expect(res.parts.some((p): p is ValidityPart => p.kind === "validity")).toBe(true);
  });

  it("keeps the event UTxO's reference script on the continuation without preserveScriptRefCode (L2.11 preprod)", () => {
    // The event UTxO as CreateEvent leaves it: the event policy as reference script.
    const withRef = toMeshUtxo({
      txHash: "ee".repeat(32),
      outputIndex: 0,
      address: SCRIPTS.event.address,
      value: { lovelace: 30_000_000n, [POLICY_E + EVENT_TOKEN_NAME]: 1n },
      datum: { type: "inline", data: { type: "CBOR", content: encodeEventDatum(BASE_EVENT).cbor } },
      script: { type: "plutus", version: "V3", code: POLICY.code, hash: POLICY_E },
    } as Parameters<typeof toMeshUtxo>[0]);
    const continuation = (preserveScriptRefCode?: string) =>
      buildMarkAbsentParts({
        event: BASE_EVENT,
        eventUtxo: withRef,
        staffPkh: PKH_STAFF_2,
        scripts: SCRIPTS,
        now: EVENT_DATE - 60_000,
        preserveScriptRefCode,
      }).parts.find((p): p is OutputPart => p.kind === "output")!.output;

    expect(continuation().script_ref).toBeDefined();
    expect(continuation().script_ref).toEqual(continuation(POLICY.code).script_ref);
    // Without a reference script there is none to keep.
    const plain = buildMarkAbsentParts({
      event: BASE_EVENT,
      eventUtxo: makeEventUtxo(BASE_EVENT),
      staffPkh: PKH_STAFF_2,
      scripts: SCRIPTS,
      now: EVENT_DATE - 60_000,
    }).parts.find((p): p is OutputPart => p.kind === "output")!.output;
    expect(plain.script_ref).toBeUndefined();
  });

  it("closeLots burns multiple LOT tokens in one tx (D-11) and rejects when no lot is closable", () => {
    const openLot1 = makeLot({ eventPolicy: POLICY_E, first: 1, last: 5, sold: 2 }, 0);
    const openLot2 = makeLot({ eventPolicy: POLICY_E, first: 6, last: 10, sold: 1 }, 1);
    const fullLot = makeLot({ eventPolicy: POLICY_E, first: 1, last: 5, sold: 5 }, 2);

    // Before eventDate, OnSale, not full -> rejected
    expect(() =>
      buildCloseLotsParts({
        event: BASE_EVENT,
        eventUtxo: makeEventUtxo(BASE_EVENT),
        lots: [openLot1, openLot2],
        scripts: SCRIPTS,
        eventPolicyCode: POLICY.code,
        now: EVENT_DATE - 60_000,
      }),
    ).toThrow(InvalidEventStateError);

    // After eventDate -> closes both open lots in a single tx, burning -2 LOT
    const afterRes = buildCloseLotsParts({
      event: BASE_EVENT,
      eventUtxo: makeEventUtxo(BASE_EVENT),
      lots: [openLot1, openLot2],
      scripts: SCRIPTS,
      eventPolicyCode: POLICY.code,
      now: EVENT_DATE + 1_000,
    });
    expect(afterRes.closedCount).toBe(2);
    const mintPart = afterRes.parts.find((p): p is MintPart => p.kind === "mint");
    expect(mintPart?.assets[LOT_TOKEN_NAME]).toBe("-2");

    // Before eventDate, full lot alone is closable
    const fullRes = buildCloseLotsParts({
      event: BASE_EVENT,
      eventUtxo: makeEventUtxo(BASE_EVENT),
      lots: [openLot1, fullLot],
      scripts: SCRIPTS,
      eventPolicyCode: POLICY.code,
      now: EVENT_DATE - 60_000,
    });
    expect(fullRes.closedCount).toBe(1);
  });

  it("preserves eventUtxo.output.scriptRef on continuations when preserveScriptRefCode is omitted (§7.0)", () => {
    const utxoWithRef = makeEventUtxo(BASE_EVENT);
    utxoWithRef.output.scriptRef = `8203${POLICY.code}`;
    const res = buildUpdateVouchersParts({
      event: BASE_EVENT,
      eventUtxo: utxoWithRef,
      amount: 4,
      scripts: SCRIPTS,
    });
    const out = res.parts.find((p): p is OutputPart => p.kind === "output");
    expect(out?.output.script_ref).toBe(`8203${POLICY.code}`);
  });

  it("closes up to the batch limit and reports the remaining eligible lots", () => {
    const lots = Array.from({ length: 20 }, (_, i) =>
      makeLot({ eventPolicy: POLICY_E, first: i * 2 + 1, last: i * 2 + 2, sold: 2 }, i),
    );
    const base = {
      event: BASE_EVENT,
      eventUtxo: makeEventUtxo(BASE_EVENT),
      scripts: SCRIPTS,
      eventPolicyCode: POLICY.code,
      now: EVENT_DATE + 1_000,
    };

    const first = buildCloseLotsParts({ ...base, lots });
    expect(MAX_CLOSE_LOTS_PER_TX).toBe(16);
    expect(first.closedCount).toBe(MAX_CLOSE_LOTS_PER_TX);
    expect(first.remainingCount).toBe(20 - MAX_CLOSE_LOTS_PER_TX);
    expect(first.parts.filter((p) => p.kind === "spend")).toHaveLength(MAX_CLOSE_LOTS_PER_TX);
    const mint = first.parts.find((p): p is MintPart => p.kind === "mint");
    expect(mint?.assets[LOT_TOKEN_NAME]).toBe(String(-MAX_CLOSE_LOTS_PER_TX));

    // The next call (the closed lots are gone from the chain) closes the rest.
    const second = buildCloseLotsParts({ ...base, lots: lots.slice(MAX_CLOSE_LOTS_PER_TX) });
    expect(second.closedCount).toBe(20 - MAX_CLOSE_LOTS_PER_TX);
    expect(second.remainingCount).toBe(0);

    const custom = buildCloseLotsParts({ ...base, lots, maxLots: 5 });
    expect(custom.closedCount).toBe(5);
    expect(custom.remainingCount).toBe(15);
    expect(() => buildCloseLotsParts({ ...base, lots, maxLots: 0 })).toThrow(ValidationError);
  });
});
