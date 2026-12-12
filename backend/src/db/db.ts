// Database handle: Postgres when DATABASE_URL is set, embedded PGlite (real
// Postgres compiled to WASM) otherwise. Same Drizzle API for both, so tests and
// `just dev` need no Docker.
import { mkdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import pg from "pg";
import { migrations } from "./migrations.js";
import { schema } from "./schema.js";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export interface DbHandle {
  db: Db;
  kind: "postgres" | "pglite";
  close(): Promise<void>;
}

export async function openDb(opts: { databaseUrl: string | null; pgliteDir?: string | null }): Promise<DbHandle> {
  if (opts.databaseUrl) {
    const pool = new pg.Pool({ connectionString: opts.databaseUrl, max: 10 });
    const db = drizzlePg(pool, { schema }) as unknown as Db;
    return { db, kind: "postgres", close: () => pool.end() };
  }
  // PGlite creates its own folder but not the parents (e.g. .data/pglite).
  if (opts.pgliteDir) mkdirSync(opts.pgliteDir, { recursive: true });
  const client = new PGlite(opts.pgliteDir ?? undefined);
  const db = drizzlePglite(client, { schema }) as unknown as Db;
  return { db, kind: "pglite", close: () => client.close() };
}

/** Rows of a raw query, for both drivers (pg returns {rows}, PGlite too). */
export async function rawRows<T>(db: Db, query: ReturnType<typeof sql>): Promise<T[]> {
  const res = (await db.execute(query)) as unknown as { rows: T[] };
  return res.rows;
}

export async function migrateUp(db: Db): Promise<string[]> {
  await db.execute(sql`CREATE TABLE IF NOT EXISTS schema_migrations (id text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
  const done = new Set((await rawRows<{ id: string }>(db, sql`SELECT id FROM schema_migrations`)).map((r) => r.id));
  const applied: string[] = [];
  for (const m of migrations) {
    if (done.has(m.id)) continue;
    await db.transaction(async (tx) => {
      for (const stmt of splitStatements(m.up)) await tx.execute(sql.raw(stmt));
      await tx.execute(sql`INSERT INTO schema_migrations (id) VALUES (${m.id})`);
    });
    applied.push(m.id);
  }
  return applied;
}

export async function migrateDown(db: Db): Promise<string[]> {
  const done = (await rawRows<{ id: string }>(db, sql`SELECT id FROM schema_migrations ORDER BY id DESC`)).map((r) => r.id);
  for (const id of done) {
    const m = migrations.find((x) => x.id === id);
    if (!m) throw new Error(`unknown migration ${id}`);
    await db.transaction(async (tx) => {
      for (const stmt of splitStatements(m.down)) await tx.execute(sql.raw(stmt));
      await tx.execute(sql`DELETE FROM schema_migrations WHERE id = ${id}`);
    });
  }
  return done;
}

const splitStatements = (s: string): string[] =>
  s
    .split(/;\s*$/m)
    .map((x) => x.trim())
    .filter(Boolean);
