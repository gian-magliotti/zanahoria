// Regression: `just frontend` keeps the DB on disk (.data/pglite) but the mock
// chain lives in memory. On restart the seed recreated the demo event and the
// staff profiles insert hit their primary key, so the API crashed on boot.
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { migrateUp, openDb, type DbHandle } from "../src/db/db.js";
import { staffProfiles } from "../src/db/schema.js";

describe("demo seed", () => {
  let handle: DbHandle;
  afterEach(async () => handle.close());

  it("boots twice on the same database (fresh mock chain each time)", async () => {
    handle = await openDb({ databaseUrl: null });
    await migrateUp(handle.db);
    const config = loadConfig({ NODE_ENV: "test", CARROT_SEED_DEMO: "1" });
    for (let boot = 0; boot < 2; boot++) {
      const app = await createApp({ config, db: handle.db }, { logger: false });
      await app.close();
    }
    expect(await handle.db.select().from(staffProfiles)).toHaveLength(2);
  });
});
