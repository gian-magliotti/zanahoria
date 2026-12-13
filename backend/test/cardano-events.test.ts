// The real chain's ticket history: what each kind of transaction means.
import { encodeTicketDatum, userTokenName } from "zanahoria-off-chain";
import { expect, it } from "vitest";
import { CardanoTicketEvents, type ChainReader, type ChainTx, type ChainUtxo, ticketEventsOf } from "../src/chain/cardano-events.js";
import { ALICE, BOB, ORG } from "./helpers.js";

const TICKETS = "addr_test1wprp9p4nux3p6ev28x99tg6xff7j9a78dlnv3zhc3rsx3jgqp2hpy";
/** A real wallet address and its payment key hash. */
const WALLET = "addr_test1qptzeu6agzp5d2nx50gr6k0svwlz6huvkcfgqvaelt2dlu6wrkawxvykwpe2gw338npl7z792gql3vk58f3g6wj5kfkqv88m53";
const WALLET_PKH = "562cf35d408346aa66a3d03d59f063be2d5f8cb6128033b9fad4dff3";
const EVENT = "e1".repeat(28);

const locked = (owner: string, listed: bigint | null = null, policy = EVENT): ChainUtxo => ({
  address: TICKETS,
  units: [policy + userTokenName(1)],
  lovelace: 2n,
  datum: encodeTicketDatum({
    eventPolicy: policy,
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
const inWallet: ChainUtxo = { address: WALLET, units: [EVENT + userTokenName(1)], datum: null, lovelace: 1n };
const tx = (inputs: ChainUtxo[], outputs: ChainUtxo[], height = 1, index = 0): ChainTx => ({
  hash: `tx${height}-${index}`,
  height,
  index,
  time: height * 1_000,
  inputs,
  outputs,
});
const did = (inputs: ChainUtxo[], outputs: ChainUtxo[]) => ticketEventsOf(tx(inputs, outputs), TICKETS).map((e) => [e.status, e.ownerPkh]);

it("understands each thing that can happen to a ticket", () => {
  expect(did([], [locked(ALICE)])).toEqual([["locked", ALICE]]);
  expect(did([locked(ALICE)], [locked(ALICE, 12n)])).toEqual([["listed", ALICE]]);
  expect(did([locked(ALICE, 12n)], [locked(ALICE)])).toEqual([["locked", ALICE]]);
  expect(did([locked(ALICE, 12n)], [locked(BOB)])).toEqual([["resold", ALICE], ["locked", BOB]]);
  expect(did([locked(ALICE)], [inWallet])).toEqual([["retired", ALICE]]);
  expect(did([inWallet], [])).toEqual([["burned", WALLET_PKH]]);
});

it("ignores what isn't a move: vouchers used, garbage and a souvenir sent back to the contract", () => {
  expect(did([locked(ALICE)], [locked(ALICE)])).toEqual([]);
  expect(did([], [{ ...locked(ALICE), datum: "d87980" }])).toEqual([]);
  expect(did([], [{ ...locked(ALICE), units: ["f0".repeat(28) + userTokenName(1)] }])).toEqual([]);
  expect(did([inWallet], [locked(ALICE)])).toEqual([]);
});

function source(txs: ChainTx[], batch = 2) {
  const reads: string[][] = [];
  const reader: ChainReader = {
    batch,
    tip: async () => 100,
    txsAfter: async (address, height) => (address === TICKETS ? txs.filter((t) => t.height > height) : []),
    read: async (refs) => {
      reads.push(refs.map((r) => r.hash));
      return txs.filter((t) => refs.some((r) => r.hash === t.hash)).reverse();
    },
  };
  return { reads, reader, src: new CardanoTicketEvents(reader, { tickets: TICKETS, ticketReference: "other" }, async () => new Set([EVENT])) };
}

it("reads whole blocks in order and goes on where it was", async () => {
  const { src } = source([tx([], [locked(ALICE)], 1), tx([locked(ALICE)], [locked(ALICE, 12n)], 2, 0), tx([locked(ALICE, 12n)], [locked(BOB)], 2, 1), tx([locked(BOB)], [inWallet], 3)]);
  const first = await src.fetch(null, 2);
  expect(first.events.map((e) => e.status)).toEqual(["locked", "listed", "resold", "locked"]);
  const next = await src.fetch(src.cursorOf(first.events.at(-1)!), 2);
  expect(next.events.map((e) => e.status)).toEqual(["retired"]);
});

it("look-alike tokens of events that don't exist neither show nor get in the way", async () => {
  const fake = "f0".repeat(28);
  const { src } = source([...[1, 2, 3, 4].map((h) => tx([], [locked(ALICE, null, fake)], h)), tx([], [locked(ALICE)], 5)]);
  expect((await src.fetch(null, 1)).events.map((e) => e.eventPolicy)).toEqual([EVENT]);
});

it("doesn't download a transaction twice", async () => {
  const { src, reads } = source([tx([locked(ALICE)], [locked(ALICE)], 1)]);
  await src.fetch(null, 10);
  await src.fetch(null, 10);
  expect(reads).toEqual([["tx1-0"]]);
});

it("stops if the provider doesn't have a transaction yet, so none is skipped", async () => {
  const { src, reader } = source([tx([], [locked(ALICE)], 1)]);
  reader.read = async () => [];
  await expect(src.fetch(null, 10)).rejects.toThrow(/doesn't have/);
});
