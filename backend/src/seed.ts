// Demo data for the mock chain (CARROT_SEED_DEMO=1): one event on sale with
// two staff members, so the portals have something to show on first run.
import { Inject, Injectable, Logger, type OnApplicationBootstrap } from "@nestjs/common";
import type { CarrotClient } from "zanahoria-shared";
import type { AppConfig } from "./config.js";
import type { Db } from "./db/db.js";
import { events, staffProfiles } from "./db/schema.js";
import { CARROT_CLIENT, CLOCK, type Clock, CONFIG, DB } from "./tokens.js";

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
    const day = 86_400_000;
    const plan = await this.chain.createEvent({
      organizer: DEMO.organizer,
      ticketPrice: 25_000_000n,
      maxResaleSurcharge: 2_000,
      resaleFee: 500,
      maxTickets: 120,
      vouchersPerTicket: 2,
      staff: [
        { pkh: DEMO.door, payment: { kind: "Percentage", bp: 1_500 } },
        { pkh: DEMO.bar, payment: { kind: "Percentage", bp: 1_000 } },
      ],
      eventDate: this.now() + 7 * day,
      distributionDate: this.now() + 8 * day,
    });
    await this.chain.submit(plan.unsignedTxHex);
    await this.db
      .insert(events)
      .values({
        eventPolicy: plan.eventPolicy,
        name: "Carrot Night Vol. 1",
        description: "Bauhaus techno night. Every ticket comes with two drink vouchers.",
        location: "Mar del Plata, AR",
        organizerPkh: DEMO.organizer,
      })
      .onConflictDoNothing();
    await this.db.insert(staffProfiles).values([
      { eventPolicy: plan.eventPolicy, staffPkh: DEMO.door, displayName: "Juana", role: "door" },
      { eventPolicy: plan.eventPolicy, staffPkh: DEMO.bar, displayName: "Tomás", role: "bar" },
    ])
      // The DB may outlive the in-memory mock chain (PGLITE_DIR): reseeding the same event is a no-op.
      .onConflictDoNothing();
    this.log.log(`demo event ${plan.eventPolicy.slice(0, 8)}… created`);
  }
}
