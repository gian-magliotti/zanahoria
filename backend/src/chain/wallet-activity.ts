// "My transactions": the last things a wallet did with Carrot on the real chain. Everything comes from the transactions themselves, nothing is stored.
import { deserializeAddress, pubKeyAddress, serializeAddressObj } from "@meshsdk/core";
import { decodeEscrowDatum, decodeEventDatum, parseUserTokenNumber } from "zanahoria-off-chain";
import { type api, EVENT_TOKEN_NAME } from "zanahoria-shared";
import { type ChainReader, type ChainTx, type ChainUtxo, ticketEventsOf } from "./cardano-events.js";
import type { ContractAddresses } from "./real-client.js";

export interface WalletMove {
  txHash: string;
  at: number;
  kind: api.TransactionKind;
  eventPolicy: string | null;
  tickets: number[];
  net: bigint;
}

const SHOWN = 30;
/** How far back to look for them among the wallet's other transactions. */
const LOOKED_AT = 200;
const REMEMBERED = 1_000;
const POLICY_LENGTH = 56;

function read<T>(decode: (cbor: string) => T, u: ChainUtxo | undefined): T | null {
  try {
    return u?.datum ? decode(u.datum) : null;
  } catch {
    return null; // Garbage sent to the contract.
  }
}

const TICKET_KIND = { listed: "listed", resold: "resold", retired: "withdrawn", burned: "burned" } as const;

/** What `tx` meant for the owner of the key `pkh`, whose addresses are `mine`; null if it has nothing to do with Carrot. */
export function moveOf(tx: ChainTx, contracts: ContractAddresses, pkh: string, mine: string[]): WalletMove | null {
  const sum = (list: ChainUtxo[]) => list.filter((u) => mine.includes(u.address)).reduce((n, u) => n + u.lovelace, 0n);
  const net = sum(tx.outputs) - sum(tx.inputs);
  const is = (kind: api.TransactionKind, eventPolicy: string | null = null, tickets: number[] = []): WalletMove => ({
    txHash: tx.hash,
    at: tx.time,
    kind,
    eventPolicy,
    tickets,
    net,
  });

  const ticketsIn = (list: ChainUtxo[]) =>
    list.flatMap((u) => u.units).flatMap((unit) => {
      const number = parseUserTokenNumber(unit.slice(POLICY_LENGTH));
      return number === null ? [] : [{ policy: unit.slice(0, POLICY_LENGTH), number }];
    });
  const spent = ticketsIn(tx.inputs);
  const escrow = tx.inputs.find((u) => u.address === contracts.escrow);
  // Both a refund and a payout empty the escrow, but only the refund shows the ticket.
  if (escrow && spent.length > 0) return is("refunded", spent[0]!.policy, spent.map((t) => t.number));
  if (escrow) return is("paid", read(decodeEscrowDatum, escrow)?.eventPolicy ?? null);

  const all = ticketEventsOf(tx, contracts.tickets);
  const moved = all.filter((e) => e.ownerPkh === pkh);
  if (moved.length > 0) {
    const [first] = moved as [(typeof moved)[0]];
    const { status, eventPolicy, number } = first;
    const numbers = moved.map((e) => e.number);
    if (status !== "locked") return is(TICKET_KIND[status], eventPolicy, numbers);
    // It came back to the same owner without a sale: they took it off the market.
    const resold = all.some((e) => e.status === "resold" && e.number === number);
    return is(resold ? "bought_resale" : spent.length > 0 ? "unlisted" : "bought", eventPolicy, numbers);
  }

  // Someone else's purchase or resale, which leaves a part to the organizer and the platform.
  if (all.length > 0) return net > 0n ? is("fee", all[0]!.eventPolicy, [...new Set(all.map((e) => e.number))]) : null;

  const eventIn = (list: ChainUtxo[]) => list.find((u) => u.address === contracts.event && u.units.some((x) => x.slice(POLICY_LENGTH) === EVENT_TOKEN_NAME));
  const [before, after] = [read(decodeEventDatum, eventIn(tx.inputs)), read(decodeEventDatum, eventIn(tx.outputs))];
  if (after) {
    const kind = !before
      ? "event_created"
      : before.status === after.status
        ? "event_changed"
        : after.status === "Cancelled"
          ? "event_cancelled"
          : "payout_started";
    return is(kind, after.eventPolicy);
  }
  if (spent.length > 0 && tx.inputs.some((u) => u.address === contracts.tickets)) {
    return is("vouchers", spent[0]!.policy, spent.map((t) => t.number));
  }
  const lot = tx.inputs.find((u) => u.address === contracts.lot);
  if (lot && !tx.outputs.some((u) => u.address === contracts.lot)) {
    return is("lots_closed", lot.units.find((u) => u !== "lovelace")?.slice(0, POLICY_LENGTH) ?? null);
  }
  return null;
}

export class WalletActivity {
  /** Transactions never change once they are in a block. */
  private readonly seen = new Map<string, ChainTx>();

  constructor(
    private readonly reader: ChainReader,
    private readonly contracts: ContractAddresses,
  ) {}

  /** Newest first. */
  async of(address: string): Promise<WalletMove[]> {
    const pkh = deserializeAddress(address).pubKeyHash;
    // Payments can also arrive at the address made of the key alone.
    const mine = [...new Set([address, serializeAddressObj(pubKeyAddress(pkh), address.startsWith("addr_test") ? 0 : 1)])];
    const lists = await Promise.all(mine.map((a) => this.reader.txsAfter(a, 0)));
    const refs = [...new Map(lists.flat().map((r) => [r.hash, r])).values()].sort((a, b) => b.height - a.height).slice(0, LOOKED_AT);

    const moves: WalletMove[] = [];
    for (let i = 0; i < refs.length && moves.length < SHOWN; i += this.reader.batch) {
      const some = refs.slice(i, i + this.reader.batch);
      const missing = some.filter((r) => !this.seen.has(r.hash));
      if (missing.length > 0) for (const tx of await this.reader.read(missing)) this.seen.set(tx.hash, tx);
      const txs = some.flatMap((r) => this.seen.get(r.hash) ?? []).sort((a, b) => b.height - a.height || b.index - a.index);
      moves.push(...txs.flatMap((tx) => moveOf(tx, this.contracts, pkh, mine) ?? []));
    }
    for (const hash of this.seen.keys()) {
      if (this.seen.size <= REMEMBERED) break;
      this.seen.delete(hash);
    }
    return moves.slice(0, SHOWN);
  }
}
