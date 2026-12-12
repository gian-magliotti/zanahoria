// The demo database may outlive the in-memory mock chain (PGLITE_DIR, or Postgres
// on Render). Each boot starts a new chain that reuses the same event ids.
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "zanahoria-shared";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { migrateUp, openDb, type DbHandle } from "../src/db/db.js";
import { checkIns, eventImages, events, staffProfiles, users } from "../src/db/schema.js";
import { readOnChainDemo } from "../src/demo-events.js";
import { DemoSeed } from "../src/seed.js";

vi.mock("../src/demo-events.js", async (original) => ({
  ...(await original<typeof import("../src/demo-events.js")>()),
  readOnChainDemo: vi.fn(async () => null),
}));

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
    const crumb = body.find((e: { name: string }) => e.name === "Wild Crumb");
    expect(crumb.vouchers.map(api.decodeVoucherLabel)).toEqual(["BREAD", "COFFEE"]);
    await second.close();
  });

  it("names the demo events that live on a public network, once", async () => {
    handle = await openDb({ databaseUrl: null });
    await migrateUp(handle.db);
    const policy = "ab".repeat(28);
    vi.mocked(readOnChainDemo).mockResolvedValue({ network: "preprod", organizer: "1a".repeat(28), events: { "brief-orbit": policy } });
    const boot = (network: "preprod" | "preview") =>
      new DemoSeed({ ...loadConfig({ NODE_ENV: "test", CARROT_SEED_DEMO: "1" }), chain: "real", network }, {} as never, handle.db, Date.now).onApplicationBootstrap();

    await boot("preview");
    expect(await handle.db.select().from(events)).toHaveLength(0);
    await boot("preprod");
    await boot("preprod");
    expect(await handle.db.select().from(events)).toMatchObject([{ eventPolicy: policy, name: "Brief Orbit" }]);
    expect(await handle.db.select().from(eventImages)).toHaveLength(2);
  });

  it("drops what the mock chain left once the app moves to a public network, but keeps the users", async () => {
    handle = await openDb({ databaseUrl: null });
    await migrateUp(handle.db);
    vi.mocked(readOnChainDemo).mockResolvedValue(null);
    const config = loadConfig({ NODE_ENV: "test", CARROT_SEED_DEMO: "1" });
    await (await createApp({ config, db: handle.db }, { logger: false })).close();
    await handle.db.insert(users).values({ walletAddress: "a", walletPkh: "p", loginType: "extension" });
    expect(await handle.db.select().from(events)).toHaveLength(5);

    const boot = () => new DemoSeed({ ...config, chain: "real" }, {} as never, handle.db, Date.now).onApplicationBootstrap();
    await boot();
    expect(await handle.db.select().from(events)).toHaveLength(0);
    expect(await handle.db.select().from(eventImages)).toHaveLength(0);
    expect(await handle.db.select().from(users)).toHaveLength(1);

    const real = { eventPolicy: "cd".repeat(28), name: "Real", organizerPkh: "1b".repeat(28) };
    await handle.db.insert(events).values(real);
    await boot();
    expect(await handle.db.select().from(events)).toMatchObject([real]);
  });
});
