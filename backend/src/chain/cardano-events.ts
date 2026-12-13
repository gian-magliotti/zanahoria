// The ticket history of the real chain (L4.5): reads the transactions that touched
// the ticket contracts and works out what each one did to each ticket. It compares
// who held the ticket before and after, so it needs no redeemers.
import { deserializeAddress } from "@meshsdk/core";
import { decodeTicketDatum, parseUserTokenNumber } from "zanahoria-off-chain";
import type { ProviderUpstream } from "./real-client.js";
import type { TicketChainEvent, TicketEventSource } from "./ticket-events.js";

export interface ChainUtxo {
  address: string;
  /** Policy + name (hex) of every token in it. */
  units: string[];
  /** Inline datum, CBOR hex. */
  datum: string | null;
  lovelace: bigint;
}
export interface TxRef {
  hash: string;
  height: number;
  /** POSIX ms. */
  time: number;
}
export interface ChainTx extends TxRef {
  /** Position in its block. */
  index: number;
  inputs: ChainUtxo[];
  outputs: ChainUtxo[];
}
export interface ChainReader {
  tip(): Promise<number>;
  /** Every transaction of an address in blocks after `height`. */
  txsAfter(address: string, height: number): Promise<TxRef[]>;
  /** At most `batch` transactions at a time. */
  read(refs: TxRef[]): Promise<ChainTx[]>;
  batch: number;
}

const POLICY_LENGTH = 56;

/** Which tickets a side of a transaction holds, by token. */
function holders(utxos: ChainUtxo[], ticketsAddress: string) {
  const held = new Map<string, { policy: string; number: number; address: string; locked: { owner: string; listed: bigint | null } | null }>();
  for (const u of utxos) {
    for (const unit of u.units) {
      const number = parseUserTokenNumber(unit.slice(POLICY_LENGTH));
      if (number === null) continue;
      const policy = unit.slice(0, POLICY_LENGTH);
      let locked = null;
      if (u.address === ticketsAddress && u.datum) {
        try {
          const d = decodeTicketDatum(u.datum);
          if (d.eventPolicy === policy && d.number === number) locked = { owner: d.owner, listed: d.listed };
        } catch {
          // Garbage sent to the contract.
        }
      }
      held.set(unit, { policy, number, address: u.address, locked });
    }
  }
  return held;
}

/** What one transaction did to the tickets. */
export function ticketEventsOf(tx: ChainTx, ticketsAddress: string): TicketChainEvent[] {
  const before = holders(tx.inputs, ticketsAddress);
  const after = holders(tx.outputs, ticketsAddress);
  const events: TicketChainEvent[] = [];
  for (const unit of new Set([...before.keys(), ...after.keys()])) {
    const [was, is] = [before.get(unit), after.get(unit)];
    const { policy, number } = (was ?? is)!;
    const add = (status: TicketChainEvent["status"], ownerPkh: string) =>
      events.push({ eventPolicy: policy, number, ownerPkh, status, txHash: tx.hash, slot: tx.height, at: tx.time });

    if (!was) {
      if (is!.locked) add("locked", is!.locked.owner);
    } else if (!is) {
      const owner = was.locked?.owner ?? deserializeAddress(was.address).pubKeyHash;
      if (owner) add("burned", owner);
    } else if (was.locked && is.locked) {
      if (was.locked.owner !== is.locked.owner) {
        add("resold", was.locked.owner);
        add("locked", is.locked.owner);
      } else if (was.locked.listed !== is.locked.listed) {
        add(is.locked.listed === null ? "locked" : "listed", is.locked.owner);
      }
    } else if (was.locked) {
      add("retired", was.locked.owner);
    }
  }
  return events;
}

export class CardanoTicketEvents implements TicketEventSource {
  /** Transactions already read that the cursor hasn't passed yet. */
  private read = new Map<string, { height: number; events: TicketChainEvent[] }>();

  constructor(
    private readonly reader: ChainReader,
    private readonly addresses: { tickets: string; ticketReference: string },
    /** Policies of real Carrot events: anyone can send look-alike tokens to the contract. */
    private readonly eventPolicies: () => Promise<Set<string>>,
  ) {}

  /** Whole blocks, oldest first, until there are `limit` events or nothing else to read. */
  async fetch(cursor: string | null, limit: number) {
    const from = Number(cursor ?? 0);
    for (const [hash, tx] of this.read) if (tx.height <= from) this.read.delete(hash);
    // Burning happens in the wallet: only the reference token's contract sees it.
    const [tip, ...lists] = await Promise.all([
      this.reader.tip(),
      this.reader.txsAfter(this.addresses.tickets, from),
      this.reader.txsAfter(this.addresses.ticketReference, from),
    ]);
    const refs = [...new Map(lists.flat().map((r) => [r.hash, r])).values()].sort((a, b) => a.height - b.height);

    const real = refs.length > 0 ? await this.eventPolicies() : new Set<string>();
    const events: TicketChainEvent[] = [];
    for (let i = 0; i < refs.length && events.length < limit; ) {
      let end = Math.min(i + this.reader.batch, refs.length);
      while (end < refs.length && refs[end]!.height === refs[end - 1]!.height) end++;
      const block = refs.slice(i, end);
      const unread = block.filter((r) => !this.read.has(r.hash));
      for (let j = 0; j < unread.length; j += this.reader.batch) {
        const txs = await this.reader.read(unread.slice(j, j + this.reader.batch));
        for (const tx of txs.sort((a, b) => a.height - b.height || a.index - b.index)) {
          this.read.set(tx.hash, { height: tx.height, events: ticketEventsOf(tx, this.addresses.tickets) });
        }
      }
      for (const r of block) {
        const tx = this.read.get(r.hash);
        if (!tx) throw new Error(`the provider doesn't have transaction ${r.hash} yet`);
        events.push(...tx.events.filter((e) => real.has(e.eventPolicy)));
      }
      i = end;
    }
    return { events, tip };
  }

  cursorOf(event: TicketChainEvent): string {
    return String(event.slot);
  }
}

// ---------- providers ----------

const TIMEOUT_MS = 20_000;

async function ask<T>(up: ProviderUpstream, path: string, body?: unknown): Promise<T | null> {
  const res = await fetch(`${up.url}/${path}`, {
    method: body ? "POST" : "GET",
    headers: { ...up.headers, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${up.name} answered ${res.status} to ${path.split("?")[0]}`);
  return (await res.json()) as T;
}

type KoiosUtxo = {
  value: string;
  payment_addr: { bech32: string };
  asset_list: { policy_id: string; asset_name: string | null }[] | null;
  inline_datum: { bytes: string | null } | null;
};

export function koiosReader(up: ProviderUpstream): ChainReader {
  const PAGE = 1_000;
  const utxo = (u: KoiosUtxo): ChainUtxo => ({
    address: u.payment_addr.bech32,
    units: (u.asset_list ?? []).map((a) => a.policy_id + (a.asset_name ?? "")),
    datum: u.inline_datum?.bytes ?? null,
    lovelace: BigInt(u.value),
  });
  return {
    batch: 25,
    async tip() {
      const [tip] = (await ask<{ block_height?: number; block_no?: number }[]>(up, "tip")) ?? [];
      return tip?.block_height ?? tip?.block_no ?? 0;
    },
    async txsAfter(address, height) {
      const found: TxRef[] = [];
      for (let offset = 0; ; offset += PAGE) {
        const rows =
          (await ask<{ tx_hash: string; block_height: number; block_time: number }[]>(
            up,
            `address_txs?order=block_height.asc,tx_hash.asc&limit=${PAGE}&offset=${offset}`,
            { _addresses: [address], _after_block_height: height },
          )) ?? [];
        found.push(...rows.map((r) => ({ hash: r.tx_hash, height: r.block_height, time: r.block_time * 1_000 })));
        if (rows.length < PAGE) return found.filter((r) => r.height > height);
      }
    },
    async read(refs) {
      const rows = await ask<{ tx_hash: string; block_height: number; tx_timestamp: number; tx_block_index: number; inputs: KoiosUtxo[]; outputs: KoiosUtxo[] }[]>(
        up,
        "tx_info?select=tx_hash,block_height,tx_timestamp,tx_block_index,inputs,outputs",
        // Koios only fills in the datums when both scripts and bytecode are asked for.
        { _tx_hashes: refs.map((r) => r.hash), _inputs: true, _assets: true, _scripts: true, _bytecode: true },
      );
      return (rows ?? []).map((t) => ({
        hash: t.tx_hash,
        height: t.block_height,
        time: t.tx_timestamp * 1_000,
        index: t.tx_block_index,
        inputs: t.inputs.map(utxo),
        outputs: t.outputs.map(utxo),
      }));
    },
  };
}

type BlockfrostUtxo = {
  address: string;
  amount: { unit: string; quantity: string }[];
  inline_datum: string | null;
  collateral?: boolean;
  reference?: boolean;
};

export function blockfrostReader(up: ProviderUpstream): ChainReader {
  const PAGE = 100;
  const index = new Map<string, number>();
  const utxos = (list: BlockfrostUtxo[]): ChainUtxo[] =>
    list
      .filter((u) => !u.collateral && !u.reference)
      .map((u) => ({
        address: u.address,
        units: u.amount.map((a) => a.unit),
        datum: u.inline_datum,
        lovelace: BigInt(u.amount.find((a) => a.unit === "lovelace")?.quantity ?? 0),
      }));
  return {
    batch: 5,
    tip: async () => (await ask<{ height: number }>(up, "blocks/latest"))?.height ?? 0,
    async txsAfter(address, height) {
      const found: TxRef[] = [];
      for (let page = 1; ; page++) {
        const rows =
          (await ask<{ tx_hash: string; tx_index: number; block_height: number; block_time: number }[]>(
            up,
            `addresses/${address}/transactions?order=asc&count=${PAGE}&page=${page}&from=${height + 1}`,
          )) ?? [];
        for (const r of rows) {
          index.set(r.tx_hash, r.tx_index);
          found.push({ hash: r.tx_hash, height: r.block_height, time: r.block_time * 1_000 });
        }
        if (rows.length < PAGE) return found;
      }
    },
    async read(refs) {
      const txs = await Promise.all(
        refs.map(async (r) => {
          const t = await ask<{ inputs: BlockfrostUtxo[]; outputs: BlockfrostUtxo[] }>(up, `txs/${r.hash}/utxos`);
          return t && { ...r, index: index.get(r.hash) ?? 0, inputs: utxos(t.inputs), outputs: utxos(t.outputs) };
        }),
      );
      return txs.filter((t) => t !== null);
    },
  };
}

export const readerOf = (up: ProviderUpstream): ChainReader => (up.kind === "koios" ? koiosReader(up) : blockfrostReader(up));
