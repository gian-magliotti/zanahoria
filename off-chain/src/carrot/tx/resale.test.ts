import { SETTINGS_TOKEN_NAME, settingsTypedScript } from "@contracts-library/meshjs";
import { type OutputPart, pubKeyAddress, serializeAddressObj, type UTxO } from "@meshsdk/core";
import { describe, expect, it } from "vitest";
import {
  ADA_CURRENCY,
  EVENT_TOKEN_NAME,
  type EventDatum,
  InvalidEventStateError,
  type PlatformConfig,
  PlatformPausedError,
  ResalePriceExceedsCapError,
  type TicketDatum,
  TicketNotListedError,
  ValidationError,
} from "zanahoria-shared/domain";

import type { Blueprint } from "../blueprint.js";
import { encodeEventDatum, encodeTicketDatum } from "../codec.js";
import { userTokenName } from "../formulas.js";
import { estimateMinUtxo } from "../quote.js";
import { BLUEPRINT_CONTRACT, resolveScripts } from "../scripts.js";
import {
  buildBuyResaleParts,
  buildListTicketParts,
  buildUnlistTicketParts,
} from "./resale.js";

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
const PKH_BUYER = "33".repeat(28);
const PKH_PLATFORM = "44".repeat(28);
const POLICY_E = "aa".repeat(28);
const RESALE_CLOSE = 1_800_000_000_000;
const KEY_ADDR_1 = serializeAddressObj(pubKeyAddress(PKH_OWNER), 0);
const KEY_ADDR_2 = serializeAddressObj(pubKeyAddress(PKH_ORG), 0);
const KEY_ADDR_3 = serializeAddressObj(pubKeyAddress(PKH_PLATFORM), 0);

const BASE_TICKET: TicketDatum = {
  eventPolicy: POLICY_E,
  number: 1,
  owner: PKH_OWNER,
  organizer: PKH_ORG,
  currency: ADA_CURRENCY,
  originalPrice: 10_000_000n,
  maxPrice: 12_000_000n,
  resaleFee: 500,
  resaleClose: RESALE_CLOSE,
  withdrawFrom: RESALE_CLOSE + 86_400_000,
  listed: null,
};

const BASE_CONFIG: PlatformConfig = {
  platformPkh: PKH_PLATFORM,
  feeBp: 250,
  feeFixed: 0n,
  resaleFeeBp: 100,
  paused: false,
};

function makeTicketUtxo(t: TicketDatum): UTxO {
  return {
    input: { txHash: "dd".repeat(32), outputIndex: 0 },
    output: {
      address: SCRIPTS.tickets.address,
      amount: [
        { unit: "lovelace", quantity: "2000000" },
        { unit: POLICY_E + userTokenName(t.number), quantity: "1" },
      ],
      plutusData: encodeTicketDatum(t).cbor,
    },
  };
}

const ON_SALE_EVENT: EventDatum = {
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
  staff: [],
  eventDate: RESALE_CLOSE,
  distributionDate: RESALE_CLOSE + 86_400_000,
  status: "OnSale",
};

function makeEventUtxo(e: EventDatum): UTxO {
  return {
    input: { txHash: "ee".repeat(32), outputIndex: 0 },
    output: {
      address: SCRIPTS.event.address,
      amount: [
        { unit: "lovelace", quantity: "2000000" },
        { unit: e.eventPolicy + EVENT_TOKEN_NAME, quantity: "1" },
      ],
      plutusData: encodeEventDatum(e).cbor,
    },
  };
}

const EVENT_UTXO = makeEventUtxo(ON_SALE_EVENT);

const SETTINGS_UTXO: UTxO = {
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

describe("List continuation min-UTxO (L2.11 preprod)", () => {
  const listAt = (lovelace: bigint) => {
    const utxo = makeTicketUtxo(BASE_TICKET);
    utxo.output.amount[0]!.quantity = lovelace.toString();
    const res = buildListTicketParts({
      ticket: BASE_TICKET,
      ticketUtxo: utxo,
      settingsUtxo: SETTINGS_UTXO,
      config: BASE_CONFIG,
      price: 11_000_000n,
      scripts: SCRIPTS,
      now: RESALE_CLOSE - 60_000,
    });
    const out = res.parts.find(
      (p): p is OutputPart => p.kind === "output" && p.label === "ticketContinuation",
    )!;
    return { coin: BigInt(out.output.amount.coin!), min: estimateMinUtxo(out) };
  };

  it("tops the continuation up when listed = Some(price) needs more min-UTxO than the ticket holds", () => {
    // What the ticket holds after Buy: the min-UTxO of the unlisted output.
    const unlisted = buildUnlistTicketParts({
      ticket: { ...BASE_TICKET, listed: 1n },
      ticketUtxo: makeTicketUtxo(BASE_TICKET),
      scripts: SCRIPTS,
    }).parts.find((p): p is OutputPart => p.kind === "output")!;
    const held = estimateMinUtxo(unlisted);
    const { coin, min } = listAt(held);
    expect(min).toBeGreaterThan(held);
    expect(coin).toBe(min);
  });

  it("keeps the lovelace when the ticket already holds more than min-UTxO (never lowers it)", () => {
    const { coin, min } = listAt(5_000_000n);
    expect(min).toBeLessThan(5_000_000n);
    expect(coin).toBe(5_000_000n);
  });
});

describe("resale tx builders (L3.10)", () => {
  it("lists, re-lists, and rejects price > maxPrice or after resaleClose", () => {
    const res = buildListTicketParts({
      ticket: BASE_TICKET,
      ticketUtxo: makeTicketUtxo(BASE_TICKET),
      settingsUtxo: SETTINGS_UTXO,
      config: BASE_CONFIG,
      price: 11_000_000n,
      scripts: SCRIPTS,
      now: RESALE_CLOSE - 60_000,
    });
    expect(res.nextTicketDatum.listed).toBe(11_000_000n);

    // Re-listing at price 0 (transfer) is allowed
    const relist = buildListTicketParts({
      ticket: res.nextTicketDatum,
      ticketUtxo: makeTicketUtxo(res.nextTicketDatum),
      settingsUtxo: SETTINGS_UTXO,
      config: BASE_CONFIG,
      price: 0n,
      scripts: SCRIPTS,
      now: RESALE_CLOSE - 60_000,
    });
    expect(relist.nextTicketDatum.listed).toBe(0n);

    // Price > maxPrice rejected
    expect(() =>
      buildListTicketParts({
        ticket: BASE_TICKET,
        ticketUtxo: makeTicketUtxo(BASE_TICKET),
        settingsUtxo: SETTINGS_UTXO,
        config: BASE_CONFIG,
        price: 12_000_001n,
        scripts: SCRIPTS,
        now: RESALE_CLOSE - 60_000,
      }),
    ).toThrow(ResalePriceExceedsCapError);

    // After resaleClose rejected
    expect(() =>
      buildListTicketParts({
        ticket: BASE_TICKET,
        ticketUtxo: makeTicketUtxo(BASE_TICKET),
        settingsUtxo: SETTINGS_UTXO,
        config: BASE_CONFIG,
        price: 10_000_000n,
        scripts: SCRIPTS,
        now: RESALE_CLOSE,
      }),
    ).toThrow(InvalidEventStateError);
  });

  it("unlists without referencing Settings (Invariant 6: works while paused)", () => {
    const listed: TicketDatum = { ...BASE_TICKET, listed: 10_000_000n };
    const res = buildUnlistTicketParts({
      ticket: listed,
      ticketUtxo: makeTicketUtxo(listed),
      scripts: SCRIPTS,
    });
    expect(res.nextTicketDatum.listed).toBeNull();
    expect(res.parts.some((p) => p.kind === "referenceInput")).toBe(false);

    expect(() =>
      buildUnlistTicketParts({
        ticket: BASE_TICKET,
        ticketUtxo: makeTicketUtxo(BASE_TICKET),
        scripts: SCRIPTS,
      }),
    ).toThrow(TicketNotListedError);
  });

  it("buyResale pays seller, organizer, and platform (on originalPrice) and supports price=0 transfer", () => {
    const listed: TicketDatum = { ...BASE_TICKET, listed: 11_000_000n };
    const res = buildBuyResaleParts({
      ticket: listed,
      ticketUtxo: makeTicketUtxo(listed),
      settingsUtxo: SETTINGS_UTXO,
      config: BASE_CONFIG,
      event: ON_SALE_EVENT,
      eventUtxo: EVENT_UTXO,
      buyer: { pkh: PKH_BUYER },
      sellerAddress: KEY_ADDR_1,
      organizerAddress: KEY_ADDR_2,
      platformAddress: KEY_ADDR_3,
      scripts: SCRIPTS,
      now: RESALE_CLOSE - 60_000,
    });
    expect(res.nextTicketDatum.owner).toBe(PKH_BUYER);
    expect(res.nextTicketDatum.listed).toBeNull();
    expect(res.quote.organizerFee).toBe(500_000n);
    expect(res.quote.platformFee).toBe(100_000n);

    const outputs = res.parts.filter((p): p is OutputPart => p.kind === "output");
    // ticket continuation + seller + organizer + platform = 4 outputs
    expect(outputs).toHaveLength(4);

    // Settings and the event UTxO are reference inputs (L2.10: on-chain
    // BuyResale requires the event OnSale).
    const refs = res.parts.filter((p) => p.kind === "referenceInput");
    expect(refs.map((p) => p.label)).toEqual(["settings", "event"]);

    // Price = 0 transfer omits seller payout output (X-6)
    const freeTransfer: TicketDatum = { ...BASE_TICKET, listed: 0n };
    const freeRes = buildBuyResaleParts({
      ticket: freeTransfer,
      ticketUtxo: makeTicketUtxo(freeTransfer),
      settingsUtxo: SETTINGS_UTXO,
      config: BASE_CONFIG,
      event: ON_SALE_EVENT,
      eventUtxo: EVENT_UTXO,
      buyer: { pkh: PKH_BUYER },
      sellerAddress: KEY_ADDR_1,
      organizerAddress: KEY_ADDR_2,
      platformAddress: KEY_ADDR_3,
      scripts: SCRIPTS,
      now: RESALE_CLOSE - 60_000,
    });
    const freeOutputs = freeRes.parts.filter((p): p is OutputPart => p.kind === "output");
    expect(freeOutputs).toHaveLength(3); // continuation + organizer + platform

    // Paused rejected (D-5)
    expect(() =>
      buildBuyResaleParts({
        ticket: listed,
        ticketUtxo: makeTicketUtxo(listed),
        settingsUtxo: SETTINGS_UTXO,
        config: { ...BASE_CONFIG, paused: true },
        event: ON_SALE_EVENT,
        eventUtxo: EVENT_UTXO,
        buyer: { pkh: PKH_BUYER },
        sellerAddress: KEY_ADDR_1,
        organizerAddress: KEY_ADDR_2,
        platformAddress: KEY_ADDR_3,
        scripts: SCRIPTS,
        now: RESALE_CLOSE - 60_000,
      }),
    ).toThrow(PlatformPausedError);
  });
  it("buyResale is rejected unless the event is OnSale (L2.10)", () => {
    const listed: TicketDatum = { ...BASE_TICKET, listed: 5_000_000n };
    const build = (event: EventDatum) =>
      buildBuyResaleParts({
        ticket: listed,
        ticketUtxo: makeTicketUtxo(listed),
        settingsUtxo: SETTINGS_UTXO,
        config: BASE_CONFIG,
        event,
        eventUtxo: makeEventUtxo(event),
        buyer: { pkh: PKH_BUYER },
        sellerAddress: KEY_ADDR_1,
        organizerAddress: KEY_ADDR_2,
        platformAddress: KEY_ADDR_3,
        scripts: SCRIPTS,
        now: RESALE_CLOSE - 60_000,
      });
    expect(() => build({ ...ON_SALE_EVENT, status: "Cancelled" })).toThrow(
      InvalidEventStateError,
    );
    expect(() => build({ ...ON_SALE_EVENT, status: "Distributing" })).toThrow(
      InvalidEventStateError,
    );
    expect(() => build({ ...ON_SALE_EVENT, eventPolicy: "bb".repeat(28) })).toThrow(
      ValidationError,
    );
    // The event's own date bounds the resale (re-deposited datums, EC-L2-14).
    expect(() => build({ ...ON_SALE_EVENT, eventDate: RESALE_CLOSE - 60_000 })).toThrow(
      InvalidEventStateError,
    );
  });
  it("buyResale rejects a buyer key that is not 28 bytes (tickets does not check it on-chain)", () => {
    const listed: TicketDatum = { ...BASE_TICKET, listed: 5_000_000n };
    const build = (pkh: string) =>
      buildBuyResaleParts({
        ticket: listed,
        ticketUtxo: makeTicketUtxo(listed),
        settingsUtxo: SETTINGS_UTXO,
        config: BASE_CONFIG,
        event: ON_SALE_EVENT,
        eventUtxo: makeEventUtxo(ON_SALE_EVENT),
        buyer: { pkh },
        sellerAddress: KEY_ADDR_1,
        organizerAddress: KEY_ADDR_2,
        platformAddress: KEY_ADDR_3,
        scripts: SCRIPTS,
        now: RESALE_CLOSE - 60_000,
      });
    // A new owner that can never sign would lock the ticket for good.
    expect(() => build("ab".repeat(27))).toThrow(ValidationError);
    expect(() => build("ab".repeat(29))).toThrow(ValidationError);
    expect(() => build("zz".repeat(28))).toThrow(ValidationError);
    expect(() => build("AB".repeat(28))).toThrow(ValidationError);
    expect(() => build(PKH_BUYER)).not.toThrow();
  });
});
