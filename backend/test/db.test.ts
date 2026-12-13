// L4.2: migrations go up and down; constraints hold.
import { getTableConfig } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type DbHandle, migrateDown, migrateUp, openDb, rawRows } from "../src/db/db.js";
import { migrations } from "../src/db/migrations.js";
import { authNonces, checkIns, schema, tickets, users } from "../src/db/schema.js";

describe("schema & migrations", () => {
  let h: DbHandle;
  beforeAll(async () => {
    h = await openDb({ databaseUrl: null });
  });
  afterAll(() => h.close());

  it("migrations go up, down and up again", async () => {
    const ids = migrations.map((m) => m.id);
    expect(await migrateUp(h.db)).toEqual(ids);
    expect(await migrateUp(h.db)).toEqual([]);
    expect(await migrateDown(h.db)).toEqual([...ids].reverse());
    const left = await rawRows<{ n: number }>(
      h.db,
      sql`SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public' AND table_name <> 'schema_migrations'`,
    );
    expect(left[0]!.n).toBe(0);
    await migrateUp(h.db);
  });

  it("the SQL migration and the Drizzle schema declare the same columns", async () => {
    for (const table of Object.values(schema)) {
      const cfg = getTableConfig(table);
      const cols = await rawRows<{ column_name: string }>(
        h.db,
        sql`SELECT column_name FROM information_schema.columns WHERE table_name = ${cfg.name}`,
      );
      expect(cols.map((c) => c.column_name).sort(), cfg.name).toEqual(cfg.columns.map((c) => c.name).sort());
    }
  });

  it("wallet pkh and address are unique; a verified email is unique, unverified ones are not", async () => {
    const base = { walletAddress: "addr_test1a", walletPkh: "p1", loginType: "extension" as const };
    await h.db.insert(users).values(base);
    await expect(h.db.insert(users).values({ ...base, walletAddress: "addr_test1b" })).rejects.toThrow();
    await expect(h.db.insert(users).values({ ...base, walletPkh: "p2" })).rejects.toThrow();
    await h.db.insert(users).values({ walletAddress: "a3", walletPkh: "p3", loginType: "social", email: null });
    await h.db.insert(users).values({ walletAddress: "a4", walletPkh: "p4", loginType: "social", email: null });
    await h.db.insert(users).values({ walletAddress: "a5", walletPkh: "p5", loginType: "social", email: "x@y.z" });
    await h.db.insert(users).values({ walletAddress: "a6", walletPkh: "p6", loginType: "social", email: "x@y.z" });
    await h.db.insert(users).values({ walletAddress: "a7", walletPkh: "p7", loginType: "social", email: "x@y.z", emailVerified: true });
    await expect(
      h.db.insert(users).values({ walletAddress: "a8", walletPkh: "p8", loginType: "social", email: "x@y.z", emailVerified: true }),
    ).rejects.toThrow();
  });

  it("a ticket can only check in once", async () => {
    await h.db.insert(checkIns).values({ eventPolicy: "e", ticketNumber: 1, staffPkh: "s" });
    await expect(h.db.insert(checkIns).values({ eventPolicy: "e", ticketNumber: 1, staffPkh: "s2" })).rejects.toThrow();
  });

  it("ticket status is an enum", async () => {
    await expect(
      h.db.execute(sql`INSERT INTO tickets (event_policy, ticket_number, owner_pkh, status, tx_hash) VALUES ('e', 1, 'o', 'stolen', 't')`),
    ).rejects.toThrow();
    await h.db.insert(tickets).values({ eventPolicy: "e", ticketNumber: 1, ownerPkh: "o", status: "locked", txHash: "t" });
  });

  it("nonce expiry is required", async () => {
    await expect(h.db.execute(sql`INSERT INTO auth_nonces (nonce, wallet_address, message) VALUES ('n', 'a', 'm')`)).rejects.toThrow();
    await h.db.insert(authNonces).values({ nonce: "n", walletAddress: "a", message: "m", expiresAt: new Date() });
  });
});

// Regression: `just frontend` crashed on a fresh clone because PGlite does not
// create the parent folders of its data dir (.data/pglite).
describe("PGlite data dir", () => {
  it("creates missing parent folders", async () => {
    const { mkdtempSync, rmSync } = await import("node:fs");
    const { join } = await import("node:path");
    const { tmpdir } = await import("node:os");
    const root = mkdtempSync(join(tmpdir(), "carrot-db-"));
    const h = await openDb({ databaseUrl: null, pgliteDir: join(root, "nested", "pglite") });
    try {
      await migrateUp(h.db);
      expect((await rawRows<{ one: number }>(h.db, sql`select 1 as one`))[0]).toMatchObject({ one: 1 });
    } finally {
      await h.close();
      rmSync(root, { recursive: true, force: true });
    }
  });
});
