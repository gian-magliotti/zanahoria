// "My transactions": what a transaction meant for one person.
import { encodeTicketDatum, userTokenName } from "zanahoria-off-chain";
import { expect, it } from "vitest";
import type { ChainTx, ChainUtxo } from "../src/chain/cardano-events.js";
import { moveOf } from "../src/chain/wallet-activity.js";
import { ALICE, BOB, ORG } from "./helpers.js";

const contracts = {
  tickets: "addr_test1wprp9p4nux3p6ev28x99tg6xff7j9a78dlnv3zhc3rsx3jgqp2hpy",
  ticketReference: "reference",
  event: "event",
  lot: "lot",
  escrow: "escrow",
};
const EVENT = "e1".repeat(28);

const ticket = (owner: string, listed: bigint | null = null): ChainUtxo => ({
  address: contracts.tickets,
  units: [EVENT + userTokenName(1)],
  lovelace: 2n,
  datum: encodeTicketDatum({
    eventPolicy: EVENT,
    number: 1,
    owner,
    organizer: ORG,
    currency: { policy: "", name: "" },
    originalPrice: 10n,
    maxPrice: 12n,
    resaleFee: 500,
    resaleClose: 1,
    withdrawFrom: 2,
    listed,
  }).cbor,
});
const coins = (address: string, lovelace: bigint): ChainUtxo => ({ address, units: ["lovelace"], datum: null, lovelace });
const move = (pkh: string, inputs: ChainUtxo[], outputs: ChainUtxo[]) => {
  const tx: ChainTx = { hash: "t", height: 1, index: 0, time: 1, inputs, outputs };
  const m = moveOf(tx, contracts, pkh, [pkh]);
  return m && [m.kind, m.tickets, m.net];
};

it("a resale is a sale for one and a purchase for the other", () => {
  const inputs = [ticket(ALICE, 12n), coins(BOB, 20n)];
  const outputs = [ticket(BOB), coins(ALICE, 11n), coins(BOB, 7n)];
  expect(move(ALICE, inputs, outputs)).toEqual(["resold", [1], 11n]);
  expect(move(BOB, inputs, outputs)).toEqual(["bought_resale", [1], -13n]);
});

it("tells a first purchase, a listing and a change of mind apart", () => {
  expect(move(ALICE, [coins(ALICE, 20n)], [ticket(ALICE), coins(ALICE, 8n)])).toEqual(["bought", [1], -12n]);
  expect(move(ALICE, [ticket(ALICE)], [ticket(ALICE, 12n)])?.[0]).toBe("listed");
  expect(move(ALICE, [ticket(ALICE, 12n)], [ticket(ALICE)])?.[0]).toBe("unlisted");
});

it("the organizer sees their part of someone else's resale", () => {
  const outputs = [ticket(BOB), coins(ALICE, 11n), coins(ORG, 1n)];
  expect(move(ORG, [ticket(ALICE, 12n), coins(BOB, 20n)], outputs)).toEqual(["fee", [1], 1n]);
});

it("leaves out transfers that have nothing to do with Carrot", () => {
  expect(move(ALICE, [coins(BOB, 9n)], [coins(ALICE, 9n)])).toBeNull();
  expect(move(ALICE, [coins(ALICE, 9n)], [coins(BOB, 8n)])).toBeNull();
});
