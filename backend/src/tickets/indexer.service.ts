// Ticket history indexer (L4.5): pulls ticket events from the chain source and
// upserts them into `tickets`. Idempotent (PK + ON CONFLICT DO NOTHING), keeps
// its cursor in `indexer_cursor` (survives restarts) and only takes events with
// `confirmations` blocks on top (rollbacks, X-12).
import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from "@nestjs/common";
import { eq } from "drizzle-orm";
import type { AppConfig } from "../config.js";
import type { TicketEventSource } from "../chain/ticket-events.js";
import type { Db } from "../db/db.js";
import { indexerCursor, tickets } from "../db/schema.js";
import { CONFIG, DB, TICKET_EVENT_SOURCE } from "../tokens.js";

const NAME = "tickets";
/** On the real chain: at most one reading this often, and how long a page waits for it. */
const REFRESH_MS = 15_000;
const WAIT_MS = 3_000;

@Injectable()
export class IndexerService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger("Indexer");
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  /** Blocks required on top of an event before indexing it. The mock has no rollbacks. */
  confirmations: number;
  batchSize = 100;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(TICKET_EVENT_SOURCE) private readonly source: TicketEventSource | null,
    @Inject(CONFIG) private readonly cfg: AppConfig,
  ) {
    this.confirmations = cfg.chain === "mock" ? 0 : 3;
  }

  onApplicationBootstrap() {
    if (!this.source || process.env.VITEST) return;
    if (this.cfg.chain === "mock") {
      this.timer = setInterval(() => void this.tick().catch((e) => this.log.warn(String(e))), 1_000);
    } else {
      // Afterwards it reads when someone looks: public providers limit how much one can ask.
      void this.read();
    }
  }

  private lastRead = 0;
  private reading: Promise<void> | null = null;

  private read(): Promise<void> {
    if (!this.reading && Date.now() - this.lastRead >= REFRESH_MS) {
      this.reading = this.tick()
        .then(() => void (this.lastRead = Date.now()))
        .catch((e) => this.log.warn(String(e)))
        .finally(() => (this.reading = null));
    }
    return this.reading ?? Promise.resolve();
  }

  /**
   * Before showing someone's history. On the real chain a move is only indexed some
   * blocks later, so the page doesn't wait for it: it shows up the next time it asks.
   * Only the very first reading holds it, for a moment.
   */
  async catchUp(): Promise<void> {
    if (this.cfg.chain === "mock") return void (await this.tick());
    if ((await this.cursor()) !== null) return void this.read();
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([this.read(), new Promise<void>((done) => (timer = setTimeout(done, WAIT_MS)))]);
    clearTimeout(timer);
  }

  onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
  }

  async cursor(): Promise<string | null> {
    const [row] = await this.db.select().from(indexerCursor).where(eq(indexerCursor.name, NAME));
    return row?.cursor ?? null;
  }

  /** Processes everything available now. Returns the number of events indexed. */
  async tick(): Promise<number> {
    if (!this.source || this.running) return 0;
    this.running = true;
    let total = 0;
    try {
      for (;;) {
        const cursor = await this.cursor();
        const { events, tip } = await this.source.fetch(cursor, this.batchSize);
        const ready = events.filter((e) => e.slot <= tip - this.confirmations);
        // Stop at the first unconfirmed event so the cursor never skips one.
        const firstPending = events.findIndex((e) => e.slot > tip - this.confirmations);
        const batch = firstPending === -1 ? ready : events.slice(0, firstPending);
        if (batch.length === 0) break;
        await this.db.transaction(async (tx) => {
          await tx
            .insert(tickets)
            .values(
              batch.map((e) => ({
                eventPolicy: e.eventPolicy,
                ticketNumber: e.number,
                ownerPkh: e.ownerPkh,
                status: e.status,
                txHash: e.txHash,
                slot: e.slot,
                ...(e.at ? { updatedAt: new Date(e.at) } : {}),
              })),
            )
            .onConflictDoNothing();
          const next = this.source!.cursorOf(batch.at(-1)!);
          await tx
            .insert(indexerCursor)
            .values({ name: NAME, cursor: next })
            .onConflictDoUpdate({ target: indexerCursor.name, set: { cursor: next, updatedAt: new Date() } });
        });
        total += batch.length;
        if (batch.length < events.length || events.length < this.batchSize) break;
      }
    } finally {
      this.running = false;
    }
    return total;
  }
}
