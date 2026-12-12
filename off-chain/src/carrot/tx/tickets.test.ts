import { SETTINGS_TOKEN_NAME, settingsTypedScript } from "@contracts-library/meshjs";
import {
  type GuardPart,
  type MintPart,
  type OutputPart,
  pubKeyAddress,
  serializeAddressObj,
  type UTxO,
} from "@meshsdk/core";
import { describe, expect, it } from "vitest";
import {
  ADA_CURRENCY,
  type EscrowDatum,
  EVENT_TOKEN_NAME,
  type EventDatum,
  InvalidEventStateError,
  RefundPendingError,
  type TicketDatum,
  TicketListedError,
  UnauthorizedError,
  ValidationError,
  voucherTokenName,
} from "zanahoria-shared/domain";

import type { Blueprint } from "../blueprint.js";
import { encodeEscrowDatum, encodeEventDatum, encodeTicketDatum } from "../codec.js";
import { referenceTokenName, userTokenName } from "../formulas.js";
import { BLUEPRINT_CONTRACT, resolveScripts } from "../scripts.js";
import {
  buildBurnTicketParts,
  buildClaimRefundParts,
  buildRedeemParts,
  buildWithdrawTicketParts,
} from "./tickets.js";

/** The voucher type of the fixtures: "VOUCHER_DRINK" (L2.12). */
const DRINK_VOUCHER = voucherTokenName("4452494e4b");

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
const PKH_OWNER = "22".repeat(28);
const PKH_STAFF = "33".repeat(28);
const OWNER_ADDR = serializeAddressObj(pubKeyAddress(PKH_OWNER), 0);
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
  staff: [{ pkh: PKH_STAFF, payment: { kind: "Percentage", bp: 1_000 }, active: true }],
  eventDate: EVENT_DATE,
  distributionDate: DIST_DATE,
  status: "OnSale",
};

const BASE_TICKET: TicketDatum = {
  eventPolicy: POLICY_E,
  number: 1,
  owner: PKH_OWNER,
  organizer: PKH_ORG,
  currency: ADA_CURRENCY,
  originalPrice: 10_000_000n,
  maxPrice: 12_000_000n,
  resaleFee: 500,
  resaleClose: EVENT_DATE,
  withdrawFrom: DIST_DATE,
  listed: null,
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

function makeTicketUtxo(t: TicketDatum, vouchers = 2): UTxO {
  const amount = [
    { unit: "lovelace", quantity: "2000000" },
    { unit: POLICY_E + userTokenName(t.number), quantity: "1" },
  ];
  if (vouchers > 0) amount.push({ unit: POLICY_E + DRINK_VOUCHER, quantity: String(vouchers) });
  return {
    input: { txHash: "dd".repeat(32), outputIndex: 0 },
    output: { address: SCRIPTS.tickets.address, amount, plutusData: encodeTicketDatum(t).cbor },
  };
}

describe("tickets tx builders: redeem, withdraw, burn, refund (L3.11)", () => {
  it("buildRedeem requires 2 signers (owner + active staff != owner) and burns vouchers", () => {
    const res = buildRedeemParts({
      event: BASE_EVENT,
      eventUtxo: makeEventUtxo(BASE_EVENT),
      ticket: BASE_TICKET,
      ticketUtxo: makeTicketUtxo(BASE_TICKET, 2),
      amount: 1,
      staffPkh: PKH_STAFF,
      scripts: SCRIPTS,
      now: EVENT_DATE + 1_000,
      eventPolicyCode: POLICY.code,
    });

    expect(res.requiredSigners).toEqual([PKH_OWNER, PKH_STAFF]);
    expect(res.remainingVouchers).toBe(1);
    expect(res.parts.filter((p): p is GuardPart => p.kind === "guard")).toHaveLength(2);
    const mintPart = res.parts.find((p): p is MintPart => p.kind === "mint");
    expect(mintPart?.assets[DRINK_VOUCHER]).toBe("-1");

    // Rejects listed ticket
    expect(() =>
      buildRedeemParts({
        event: BASE_EVENT,
        eventUtxo: makeEventUtxo(BASE_EVENT),
        ticket: { ...BASE_TICKET, listed: 10_000_000n },
        ticketUtxo: makeTicketUtxo({ ...BASE_TICKET, listed: 10_000_000n }),
        amount: 1,
        staffPkh: PKH_STAFF,
        scripts: SCRIPTS,
        now: EVENT_DATE + 1_000,
        eventPolicyCode: POLICY.code,
      }),
    ).toThrow(TicketListedError);

    // Rejects self-redemption (staff == owner, D-7)
    const selfEvent: EventDatum = {
      ...BASE_EVENT,
      staff: [{ pkh: PKH_OWNER, payment: { kind: "Percentage", bp: 1_000 }, active: true }],
    };
    expect(() =>
      buildRedeemParts({
        event: selfEvent,
        eventUtxo: makeEventUtxo(selfEvent),
        ticket: BASE_TICKET,
        ticketUtxo: makeTicketUtxo(BASE_TICKET),
        amount: 1,
        staffPkh: PKH_OWNER,
        scripts: SCRIPTS,
        now: EVENT_DATE + 1_000,
        eventPolicyCode: POLICY.code,
      }),
    ).toThrow(UnauthorizedError);
  });

  it("withdrawTicket works after withdrawFrom (or when Cancelled) and rejects before", () => {
    expect(() =>
      buildWithdrawTicketParts({
        ticket: BASE_TICKET,
        ticketUtxo: makeTicketUtxo(BASE_TICKET),
        ownerAddress: OWNER_ADDR,
        scripts: SCRIPTS,
        now: DIST_DATE - 1_000,
      }),
    ).toThrow(InvalidEventStateError);

    const res = buildWithdrawTicketParts({
      ticket: BASE_TICKET,
      ticketUtxo: makeTicketUtxo(BASE_TICKET),
      ownerAddress: OWNER_ADDR,
      scripts: SCRIPTS,
      now: DIST_DATE,
    });
    expect(res.parts.some((p) => p.kind === "validity")).toBe(true);
  });

  it("burnTicket burns 222 + 100 + remaining vouchers and guards against unclaimed refund (EC-L2-16)", () => {
    const refUtxo: UTxO = {
      input: { txHash: "ab".repeat(32), outputIndex: 0 },
      output: {
        address: SCRIPTS.ticketReference.address,
        amount: [
          { unit: "lovelace", quantity: "1500000" },
          { unit: POLICY_E + referenceTokenName(1), quantity: "1" },
        ],
      },
    };
    const walletTicketUtxo: UTxO = {
      input: { txHash: "bc".repeat(32), outputIndex: 0 },
      output: {
        address: OWNER_ADDR,
        amount: [
          { unit: "lovelace", quantity: "1500000" },
          { unit: POLICY_E + userTokenName(1), quantity: "1" },
          { unit: POLICY_E + DRINK_VOUCHER, quantity: "1" },
        ],
      },
    };

    const cancelledEvent: EventDatum = { ...BASE_EVENT, status: "Cancelled" };
    expect(() =>
      buildBurnTicketParts({
        eventPolicy: POLICY_E,
        number: 1,
        referenceUtxo: refUtxo,
        walletTicketUtxo,
        scripts: SCRIPTS,
        event: cancelledEvent,
        hasUnclaimedEscrow: true,
        eventPolicyCode: POLICY.code,
      }),
    ).toThrow(RefundPendingError);

    const res = buildBurnTicketParts({
      eventPolicy: POLICY_E,
      number: 1,
      referenceUtxo: refUtxo,
      walletTicketUtxo,
      scripts: SCRIPTS,
      event: cancelledEvent,
      hasUnclaimedEscrow: false,
      eventPolicyCode: POLICY.code,
    });
    const mintPart = res.parts.find((p): p is MintPart => p.kind === "mint");
    expect(mintPart?.assets[userTokenName(1)]).toBe("-1");
    expect(mintPart?.assets[referenceTokenName(1)]).toBe("-1");
    expect(mintPart?.assets[DRINK_VOUCHER]).toBe("-1");
  });

  // L2.12: voucher types.
  const MERCH_VOUCHER = voucherTokenName("4d45524348");

  function twoTypeTicketUtxo(): UTxO {
    const utxo = makeTicketUtxo(BASE_TICKET, 3);
    utxo.output.amount.push({ unit: POLICY_E + MERCH_VOUCHER, quantity: "2" });
    return utxo;
  }

  it("buildRedeem burns one voucher type and keeps the others (L2.12)", () => {
    const res = buildRedeemParts({
      event: BASE_EVENT,
      eventUtxo: makeEventUtxo(BASE_EVENT),
      ticket: BASE_TICKET,
      ticketUtxo: twoTypeTicketUtxo(),
      amount: 1,
      code: "4d45524348",
      staffPkh: PKH_STAFF,
      scripts: SCRIPTS,
      now: EVENT_DATE + 1_000,
      eventPolicyCode: POLICY.code,
    });
    const mintPart = res.parts.find((p): p is MintPart => p.kind === "mint");
    expect(mintPart?.assets).toEqual({ [MERCH_VOUCHER]: "-1" });
    expect(res.remainingVouchers).toBe(1);
    const continuation = res.parts.find((p): p is OutputPart => p.kind === "output");
    expect(continuation?.output.amount.multiasset?.[POLICY_E]?.[DRINK_VOUCHER]).toBe("3");
    expect(continuation?.output.amount.multiasset?.[POLICY_E]?.[MERCH_VOUCHER]).toBe("1");
  });

  it("buildRedeem needs a code when the ticket holds several types, and rejects one it lacks (L2.12)", () => {
    const base = {
      event: BASE_EVENT,
      eventUtxo: makeEventUtxo(BASE_EVENT),
      ticket: BASE_TICKET,
      ticketUtxo: twoTypeTicketUtxo(),
      amount: 1,
      staffPkh: PKH_STAFF,
      scripts: SCRIPTS,
      now: EVENT_DATE + 1_000,
      eventPolicyCode: POLICY.code,
    };
    expect(() => buildRedeemParts(base)).toThrow(ValidationError);
    expect(() => buildRedeemParts({ ...base, code: "464f4f44" })).toThrow(ValidationError);
  });

  it("burnTicket burns every voucher type left in the wallet UTxO (L2.12)", () => {
    const refUtxo: UTxO = {
      input: { txHash: "ab".repeat(32), outputIndex: 0 },
      output: {
        address: SCRIPTS.ticketReference.address,
        amount: [
          { unit: "lovelace", quantity: "1500000" },
          { unit: POLICY_E + referenceTokenName(1), quantity: "1" },
        ],
      },
    };
    const walletTicketUtxo: UTxO = {
      input: { txHash: "bc".repeat(32), outputIndex: 0 },
      output: {
        address: OWNER_ADDR,
        amount: [
          { unit: "lovelace", quantity: "1500000" },
          { unit: POLICY_E + userTokenName(1), quantity: "1" },
          { unit: POLICY_E + DRINK_VOUCHER, quantity: "2" },
          { unit: POLICY_E + MERCH_VOUCHER, quantity: "1" },
        ],
      },
    };
    const res = buildBurnTicketParts({
      eventPolicy: POLICY_E,
      number: 1,
      referenceUtxo: refUtxo,
      walletTicketUtxo,
      scripts: SCRIPTS,
      event: { ...BASE_EVENT, status: "Distributing" },
      eventPolicyCode: POLICY.code,
    });
    const mintPart = res.parts.find((p): p is MintPart => p.kind === "mint");
    expect(mintPart?.assets[DRINK_VOUCHER]).toBe("-2");
    expect(mintPart?.assets[MERCH_VOUCHER]).toBe("-1");
  });

  it("claimRefund spends escrow + locked ticket on Cancelled event and rejects OnSale", () => {
    const escrow: EscrowDatum = {
      eventPolicy: POLICY_E,
      buyer: PKH_OWNER,
      number: 1,
      amount: 10_000_000n,
    };
    const escrowUtxo: UTxO = {
      input: { txHash: "cd".repeat(32), outputIndex: 0 },
      output: {
        address: SCRIPTS.escrow.address,
        amount: [{ unit: "lovelace", quantity: "10000000" }],
        plutusData: encodeEscrowDatum(escrow).cbor,
      },
    };

    expect(() =>
      buildClaimRefundParts({
        event: BASE_EVENT, // OnSale
        eventUtxo: makeEventUtxo(BASE_EVENT),
        escrow,
        escrowUtxo,
        holderAddress: OWNER_ADDR,
        scripts: SCRIPTS,
        lockedTicket: { ticket: BASE_TICKET, utxo: makeTicketUtxo(BASE_TICKET) },
      }),
    ).toThrow(InvalidEventStateError);

    const cancelled: EventDatum = { ...BASE_EVENT, status: "Cancelled" };
    const res = buildClaimRefundParts({
      event: cancelled,
      eventUtxo: makeEventUtxo(cancelled),
      escrow,
      escrowUtxo,
      holderAddress: OWNER_ADDR,
      scripts: SCRIPTS,
      lockedTicket: { ticket: BASE_TICKET, utxo: makeTicketUtxo(BASE_TICKET) },
    });
    expect(res.parts.filter((p) => p.kind === "spend")).toHaveLength(2);
  });
});
