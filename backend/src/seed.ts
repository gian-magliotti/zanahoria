// Demo data (CARROT_SEED_DEMO=1): five fictional events, so the portals have
// something to show on first run. On the mock chain they are created at boot with
// two staff members. On a public network they already exist (create-demo-events.ts):
// only their names and pictures, which aren't on chain, are added.
import { readFile } from "node:fs/promises";
import { Inject, Injectable, Logger, type OnApplicationBootstrap } from "@nestjs/common";
import { eq } from "drizzle-orm";
import type { CarrotClient } from "zanahoria-shared";
import type { AppConfig } from "./config.js";
import type { Db } from "./db/db.js";
import { checkIns, eventImages, events, indexerCursor, redemptionRequests, staffProfiles, tickets } from "./db/schema.js";
import { DEMO_EVENTS, type DemoEvent, demoEventInput, readOnChainDemo } from "./demo-events.js";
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
    if (!this.cfg.seedDemo) return;
    if (this.cfg.chain === "real") return this.describeOnChain();
    if ((await this.chain.listEvents()).length > 0) return;
    await this.clearOldChain();
    for (const [i, e] of DEMO_EVENTS.entries()) await this.create(e, i);
    this.log.log(`${DEMO_EVENTS.length} demo events created`);
  }

  private async describeOnChain() {
    // The database was used with the mock chain before: nothing in it exists on this network.
    const simulated = await this.db.select().from(events).where(eq(events.organizerPkh, DEMO.organizer)).limit(1);
    if (simulated.length > 0) await this.clearOldChain();
    const demo = await readOnChainDemo();
    if (demo?.network !== this.cfg.network) return;
    for (const e of DEMO_EVENTS) {
      const policy = demo.events[e.slug];
      if (policy) await this.describe(e, policy, demo.organizer);
    }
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
      ...demoEventInput(e, DEMO.organizer, [
        { pkh: DEMO.door, payment: { kind: "Percentage", bp: 1_500 } },
        { pkh: DEMO.bar, payment: { kind: "Percentage", bp: 1_000 } },
      ]),
      eventDate,
      distributionDate: planned === eventDate ? Date.parse(e.payout) : eventDate + 3 * DAY,
    });
    await this.chain.submit(plan.unsignedTxHex);
    const eventPolicy = plan.eventPolicy;
    await this.describe(e, eventPolicy, DEMO.organizer);
    await this.db.insert(staffProfiles).values([
      { eventPolicy, staffPkh: DEMO.door, displayName: "Juana", role: "door" },
      { eventPolicy, staffPkh: DEMO.bar, displayName: "Tomás", role: "bar" },
    ]);
  }

  /** Name, texts and pictures. Keeps an event that is already registered. */
  private async describe(e: DemoEvent, eventPolicy: string, organizerPkh: string) {
    const basePath = process.env.CARROT_API_BASE_PATH ?? "/api";
    const added = await this.db
      .insert(events)
      .values({
        eventPolicy,
        name: e.name,
        description: e.description,
        location: e.location,
        ...imageColumn("cover", eventPolicy, this.now(), basePath),
        ...imageColumn("ticket", eventPolicy, this.now(), basePath),
        organizerPkh,
      })
      .onConflictDoNothing()
      .returning();
    if (added.length === 0) return;
    for (const kind of ["cover", "ticket"] as const) {
      const file = await readFile(new URL(`../assets/demo/${e.slug}-${kind}.jpg`, import.meta.url));
      await this.db.insert(eventImages).values({ eventPolicy, kind, contentType: "image/jpeg", data: file.toString("base64") });
    }
  }
}
