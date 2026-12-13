// Source of on-chain ticket events for the history indexer (L4.5).
// The real chain's is in cardano-events.ts; the mock chain records the events of
// every submitted tx.
import type { CarrotClient, Party, TxPlan } from "zanahoria-shared";

export type TicketEventStatus = "locked" | "listed" | "resold" | "retired" | "burned";

export interface TicketChainEvent {
  eventPolicy: string;
  number: number;
  ownerPkh: string;
  status: TicketEventStatus;
  txHash: string;
  /** Orders the events: the block height on the real chain. */
  slot: number;
  /** When it happened, POSIX ms; the time it was indexed if missing. */
  at?: number;
}

export interface TicketEventSource {
  /** Events after `cursor` (exclusive), oldest first, plus the current chain tip. */
  fetch(cursor: string | null, limit: number): Promise<{ events: TicketChainEvent[]; tip: number }>;
  /** Cursor that points right after `event`. */
  cursorOf(event: TicketChainEvent): string;
}

type Pending = Omit<TicketChainEvent, "txHash" | "slot">[];

/**
 * Wraps the mock client: remembers what each planned tx will do to tickets and,
 * when it is submitted, appends those events to an in-memory log with a slot.
 */
export class MockChainLog implements TicketEventSource {
  private readonly log: TicketChainEvent[] = [];
  private readonly pending = new Map<string, Pending>();
  private slot = 0;

  wrap(inner: CarrotClient): CarrotClient {
    const record = <T extends TxPlan>(plan: T, events: Pending): T => {
      this.pending.set(plan.unsignedTxHex, events);
      return plan;
    };
    const ownerOf = async (p: string, n: number) => (await inner.getTicket(p, n))?.owner ?? "";
    const wrapped: CarrotClient = Object.create(inner) as CarrotClient;
    Object.assign(wrapped, {
      buyTicket: async (p: string, buyer: Party) => {
        const plan = await inner.buyTicket(p, buyer);
        return record(plan, [{ eventPolicy: p, number: plan.number, ownerPkh: buyer.pkh, status: "locked" }]);
      },
      listTicket: async (p: string, n: number, price: bigint) =>
        record(await inner.listTicket(p, n, price), [{ eventPolicy: p, number: n, ownerPkh: await ownerOf(p, n), status: "listed" }]),
      unlistTicket: async (p: string, n: number) =>
        record(await inner.unlistTicket(p, n), [{ eventPolicy: p, number: n, ownerPkh: await ownerOf(p, n), status: "locked" }]),
      buyResale: async (p: string, n: number, buyer: Party) => {
        const seller = await ownerOf(p, n);
        return record(await inner.buyResale(p, n, buyer), [
          { eventPolicy: p, number: n, ownerPkh: seller, status: "resold" },
          { eventPolicy: p, number: n, ownerPkh: buyer.pkh, status: "locked" },
        ]);
      },
      withdrawTicket: async (p: string, n: number) =>
        record(await inner.withdrawTicket(p, n), [{ eventPolicy: p, number: n, ownerPkh: await ownerOf(p, n), status: "retired" }]),
      claimRefund: async (p: string, n: number) =>
        record(await inner.claimRefund(p, n), [{ eventPolicy: p, number: n, ownerPkh: await ownerOf(p, n), status: "retired" }]),
      burnTicket: async (p: string, n: number) =>
        record(await inner.burnTicket(p, n), [{ eventPolicy: p, number: n, ownerPkh: await ownerOf(p, n), status: "burned" }]),
      submit: async (signedTxHex: string) => {
        const txHash = await inner.submit(signedTxHex);
        const events = this.pending.get(signedTxHex);
        this.pending.delete(signedTxHex);
        if (events?.length) {
          this.slot += 1;
          for (const e of events) this.log.push({ ...e, txHash, slot: this.slot });
        }
        return txHash;
      },
    });
    return wrapped;
  }

  async fetch(cursor: string | null, limit: number) {
    const from = cursor ? Number(cursor) : 0;
    return { events: this.log.slice(from, from + limit), tip: this.slot };
  }

  cursorOf(event: TicketChainEvent): string {
    return String(this.log.indexOf(event) + 1);
  }
}
