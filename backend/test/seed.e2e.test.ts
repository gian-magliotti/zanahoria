// The demo database may outlive the in-memory mock chain (PGLITE_DIR, or Postgres
// on Render). Each boot starts a new chain that reuses the same event ids.
import request from "supertest";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { migrateUp, openDb, type DbHandle } from "../src/db/db.js";
import { checkIns, staffProfiles, users } from "../src/db/schema.js";

describe("demo seed", () => {
  let handle: DbHandle;
  afterEach(async () => handle.close());

  it("boots twice on the same database without keeping rows of the lost chain", async () => {
    handle = await openDb({ databaseUrl: null });
    await migrateUp(handle.db);
    const config = loadConfig({ NODE_ENV: "test", CARROT_SEED_DEMO: "1" });
    const boot = () => createApp({ config, db: handle.db }, { logger: false });

    const first = await boot();
    const [event] = (await request(first.getHttpServer()).get("/events").expect(200)).body;
    await handle.db.insert(checkIns).values({ eventPolicy: event.eventPolicy, ticketNumber: 1, staffPkh: "s" });
    await handle.db.insert(users).values({ walletAddress: "a", walletPkh: "p", loginType: "extension" });
    await first.close();

    const second = await boot();
    const http = request(second.getHttpServer());
    const { body } = await http.get("/events").expect(200);
    expect(body).toHaveLength(5);
    expect(body.every((e: { name: string }) => !e.name.startsWith("Event "))).toBe(true);
    for (const e of body) {
      expect((await http.get(`/events/${e.eventPolicy}/image`).expect(200)).headers["content-type"]).toBe("image/jpeg");
      await http.get(`/events/${e.eventPolicy}/ticket-image`).expect(200);
    }
    expect(await handle.db.select().from(staffProfiles)).toHaveLength(10);
    expect(await handle.db.select().from(checkIns)).toHaveLength(0);
    expect(await handle.db.select().from(users)).toHaveLength(1);
    await second.close();
  });
});
