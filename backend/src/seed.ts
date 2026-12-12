// Demo data for the mock chain (CARROT_SEED_DEMO=1): five fictional events on
// sale with two staff members, so the portals have something to show on first run.
import { readFile } from "node:fs/promises";
import { Inject, Injectable, Logger, type OnApplicationBootstrap } from "@nestjs/common";
import type { CarrotClient } from "zanahoria-shared";
import type { AppConfig } from "./config.js";
import type { Db } from "./db/db.js";
import { checkIns, eventImages, events, indexerCursor, redemptionRequests, staffProfiles, tickets } from "./db/schema.js";
import { DEMO_EVENTS, type DemoEvent } from "./demo-events.js";
import { imageColumn } from "./events/events.service.js";
import { CARROT_CLIENT, CLOCK, type Clock, CONFIG, DB } from "./tokens.js";

const DAY = 86_400_000;

/** Fixed demo identities, usable with the dev login of the web app. */
export const DEMO = {
  organizer: "0a".repeat(28),
  door: "0b".repeat(28),
  bar: "0c".repeat(28),
} as const;

@Injectable()
export class DemoSeed implements OnApplicationBootstrap {
  private readonly log = new Logger("Seed");

  constructor(
    @Inject(CONFIG) private readonly cfg: AppConfig,
    @Inject(CARROT_CLIENT) private readonly chain: CarrotClient,
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly now: Clock,
  ) {}

  async onApplicationBootstrap() {
    if (!this.cfg.seedDemo || this.cfg.chain !== "mock") return;
    if ((await this.chain.listEvents()).length > 0) return;
    await this.clearOldChain();
    for (const [i, e] of DEMO_EVENTS.entries()) await this.create(e, i);
    this.log.log(`${DEMO_EVENTS.length} demo events created`);
  }

  /**
   * The mock chain lives in memory and reuses the same event ids after a restart,
   * while the database survives. Rows of the lost chain would attach themselves to
   * the new events (tickets already checked in, "event already registered").
   * Users and staff invites are kept.
   */
  private async clearOldChain() {
    for (const table of [redemptionRequests, checkIns, tickets, staffProfiles, eventImages, events, indexerCursor]) {
      await this.db.delete(table);
    }
  }

  private async create(e: DemoEvent, i: number) {
    // Once a date is near or past, the event moves to the coming weeks so it can still be created.
    const planned = Date.parse(e.date);
    const eventDate = planned > this.now() + DAY ? planned : this.now() + (i + 1) * 7 * DAY;
    const plan = await this.chain.createEvent({
      organizer: DEMO.organizer,
      ticketPrice: BigInt(e.priceAda) * 1_000_000n,
      maxResaleSurcharge: e.resaleMarkupPct * 100,
      resaleFee: e.resaleFeePct * 100,
      maxTickets: e.tickets,
      vouchersPerTicket: e.vouchers,
      staff: [
        { pkh: DEMO.door, payment: { kind: "Percentage", bp: 1_500 } },
        { pkh: DEMO.bar, payment: { kind: "Percentage", bp: 1_000 } },
      ],
      eventDate,
      distributionDate: planned === eventDate ? Date.parse(e.payout) : eventDate + 3 * DAY,
    });
    await this.chain.submit(plan.unsignedTxHex);
    const eventPolicy = plan.eventPolicy;
    const basePath = process.env.CARROT_API_BASE_PATH ?? "/api";
    await this.db.insert(events).values({
      eventPolicy,
      name: e.name,
      description: e.description,
      location: e.location,
      ...imageColumn("cover", eventPolicy, this.now(), basePath),
      ...imageColumn("ticket", eventPolicy, this.now(), basePath),
      organizerPkh: DEMO.organizer,
    });
    for (const kind of ["cover", "ticket"] as const) {
      // Same path from src/ (tests) and dist/ (production).
      const file = await readFile(new URL(`../assets/demo/${e.slug}-${kind}.jpg`, import.meta.url));
      await this.db.insert(eventImages).values({ eventPolicy, kind, contentType: "image/jpeg", data: file.toString("base64") });
    }
    await this.db.insert(staffProfiles).values([
      { eventPolicy, staffPkh: DEMO.door, displayName: "Juana", role: "door" },
      { eventPolicy, staffPkh: DEMO.bar, displayName: "Tomás", role: "bar" },
    ]);
  }
}
