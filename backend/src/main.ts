import { Logger } from "@nestjs/common";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { migrateUp, openDb } from "./db/db.js";

async function main() {
  const config = loadConfig();
  const handle = await openDb({ databaseUrl: config.databaseUrl, pgliteDir: config.pgliteDir });
  const applied = await migrateUp(handle.db);
  const log = new Logger("Carrot");
  if (applied.length) log.log(`migrations applied: ${applied.join(", ")}`);
  const app = await createApp({ config, db: handle.db }, { prefix: "api" });
  await app.listen(config.port);
  log.log(
    `API on http://localhost:${config.port}/api · db=${handle.kind}${config.pgliteDir ? `(${config.pgliteDir})` : ""} · chain=${config.chain} · network=${config.network}`,
  );
  const shutdown = async () => {
    await app.close();
    await handle.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

void main();
