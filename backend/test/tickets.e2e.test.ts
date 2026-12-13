// L4.5: ticket history indexer.
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { TicketChainEvent, TicketEventSource } from "../src/chain/ticket-events.js";
import { openDb, migrateUp, type DbHandle } from "../src/db/db.js";
import { tickets } from "../src/db/schema.js";
import { IndexerService } from "../src/tickets/indexer.service.js";
import { loadConfig } from "../src/config.js";
import { ALICE, BOB, createEvent, HOUR, makeApp, run, type TestApp } from "./helpers.js";

class FixtureSource implements TicketEventSource {
  constructor(
    public events: TicketChainEvent[],
    public tip: number,
  ) {}
  async fetch(cursor: string | null, limit: number) {
    const from = cursor ? Number(cursor) : 0;
    return { events: this.events.slice(from, from + limit), tip: this.tip };
  }
  cursorOf(e: TicketChainEvent) {
    return String(this.events.indexOf(e) + 1);
  }
}

const ev = (n: number, status: TicketChainEvent["status"], slot: number, owner = ALICE): TicketChainEvent => ({
  eventPolicy: "p".repeat(56),
  number: n,
  ownerPkh: owner,
  status,
  txHash: `tx${slot}${status}${owner.slice(0, 2)}`,
  slot,
});

describe("indexer with fixture events", () => {
  let h: DbHandle;
  beforeEach(async () => {
    h = await openDb({ databaseUrl: null });
    await migrateUp(h.db);
  });
  afterEach(() => h.close());

  const indexer = (src: TicketEventSource, confirmations = 0) => {
    const i = new IndexerService(h.db, src, { ...loadConfig({}), chain: "real" });
    i.confirmations = confirmations;
    return i;
  };

  it("indexes every status and is idempotent", async () => {
    const src = new FixtureSource(
      [ev(1, "locked", 1), ev(1, "listed", 2), ev(1, "resold", 3), ev(1, "locked", 3, BOB), ev(1, "retired", 4, BOB), ev(1, "burned", 5, BOB)],
      10,
    );
    expect(await indexer(src).tick()).toBe(6);
    await h.db.delete((await import("../src/db/schema.js")).indexerCursor); // forget the cursor: reprocess everything
    expect(await indexer(src).tick()).toBe(6);
    expect(await h.db.select().from(tickets)).toHaveLength(6);
  });

  it("persists the cursor across restarts", async () => {
    const src = new FixtureSource([ev(1, "locked", 1)], 5);
    await indexer(src).tick();
    src.events.push(ev(2, "locked", 2));
    const fresh = indexer(src);
    expect(await fresh.cursor()).toBe("1");
    expect(await fresh.tick()).toBe(1);
  });

  it("waits for k confirmations before indexing", async () => {
    const src = new FixtureSource([ev(1, "locked", 8), ev(2, "locked", 9)], 10);
    const i = indexer(src, 2);
    expect(await i.tick()).toBe(1);
    src.tip = 11;
    expect(await i.tick()).toBe(1);
    expect((await h.db.select().from(tickets).where(eq(tickets.ticketNumber, 2))).length).toBe(1);
  });
});

describe("GET /me/tickets", () => {
  let t: TestApp;
  beforeEach(async () => {
    t = await makeApp();
  });
  afterEach(() => t.close());

  it("current tickets come from the chain, history keeps every move", async () => {
    const { eventPolicy } = await createEvent(t);
    const org = await t.as("a".repeat(56));
    await org.post("/events").send({ eventPolicy, name: "Carrot Night" }).expect(201);
    const { number } = await run(t, t.client.buyTicket(eventPolicy, { pkh: ALICE, address: "x" }));
    await run(t, t.client.listTicket(eventPolicy, number, 11_000_000n));
    await run(t, t.client.unlistTicket(eventPolicy, number));
    await run(t, t.client.listTicket(eventPolicy, number, 11_000_000n));
    await run(t, t.client.buyResale(eventPolicy, number, { pkh: BOB, address: "y" }));

    const alice = await t.as(ALICE);
    const a = await alice.get("/me/tickets").expect(200);
    expect(a.body.current).toEqual([]);
    expect(a.body.history[0]).toMatchObject({ number, action: "resold", eventName: "Carrot Night", ticketImageUrl: null });
    expect(a.body.history.map((h: { action: string }) => h.action)).toEqual(["resold", "listed", "unlisted", "listed", "bought"]);

    const bob = await t.as(BOB);
    const b = await bob.get("/me/tickets").expect(200);
    expect(b.body.current[0]).toMatchObject({ number, owner: BOB, location: "contract", vouchers: 2, listed: null });
    expect(b.body.history).toMatchObject([{ action: "bought" }]);

    t.advance(49 * HOUR);
    await run(t, t.client.withdrawTicket(eventPolicy, number));
    const kept = await bob.get("/me/tickets").expect(200);
    expect(kept.body.current).toMatchObject([{ number, owner: BOB, location: "wallet", listed: null }]);
    await run(t, t.client.burnTicket(eventPolicy, number));
    const after = await bob.get("/me/tickets").expect(200);
    expect(after.body.current).toEqual([]);
    expect(after.body.history.map((h: { action: string }) => h.action)).toEqual(["burned", "withdrawn", "bought"]);
  });

  it("a refunded ticket stays visible, also when the contract no longer has it", async () => {
    const { eventPolicy } = await createEvent(t);
    const { number } = await run(t, t.client.buyTicket(eventPolicy, { pkh: ALICE, address: "x" }));
    const alice = await t.as(ALICE);
    await run(t, t.client.cancelEvent(eventPolicy));
    const before = await alice.get("/me/tickets").expect(200);
    expect(before.body.current).toMatchObject([{ number, location: "contract", refundable: true }]);

    await run(t, t.client.claimRefund(eventPolicy, number));
    // The real chain only looks at the contract.
    const all = t.client.getTicketsByOwner.bind(t.client);
    t.client.getTicketsByOwner = async (pkh) => (await all(pkh)).filter((x) => !x.withdrawn);
    const after = await alice.get("/me/tickets").expect(200);
    expect(after.body.current).toMatchObject([{ number, location: "wallet", eventStatus: "Cancelled", refundable: false }]);
    expect(after.body.history.map((h: { action: string }) => h.action)).toEqual(["refunded", "bought"]);
  });
});
