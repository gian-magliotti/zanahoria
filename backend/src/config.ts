// Backend configuration, read from the environment. Every key falls back to a
// safe local default so `just test` and `just dev` work with an empty .env.
import { randomBytes } from "node:crypto";

export type ChainMode = "mock" | "real";

export interface AppConfig {
  port: number;
  /** Postgres URL. Blank → embedded PGlite (in memory, or `pgliteDir` if set). */
  databaseUrl: string | null;
  pgliteDir: string | null;
  jwtSecret: Uint8Array;
  sessionTtlMs: number;
  nonceTtlMs: number;
  cookieSecure: boolean;
  /** Domain shown in the sign-in message. */
  appDomain: string;
  webOrigin: string;
  /** "mock" until L3's real CarrotClient is wired in (L4.12). */
  chain: ChainMode;
  network: "preprod" | "preview" | "mainnet";
  qrMaxAgeMs: number;
  qrSkewMs: number;
  redemptionTtlMs: number;
  /** Seed a demo event into the mock chain and the DB at startup. */
  seedDemo: boolean;
  production: boolean;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const production = env.NODE_ENV === "production";
  const secret = env.JWT_SECRET?.trim();
  if (production && (!secret || secret.length < 32)) {
    throw new Error("JWT_SECRET (32+ chars) is required in production");
  }
  const chain: ChainMode = env.CARROT_CHAIN === "real" ? "real" : "mock";
  if (production && chain === "mock") {
    throw new Error("CARROT_CHAIN=mock is not allowed in production");
  }
  const network = (env.CARDANO_NETWORK ?? "preprod") as AppConfig["network"];
  return {
    port: Number(env.BACKEND_PORT ?? env.PORT ?? 4000),
    databaseUrl: env.DATABASE_URL?.trim() || null,
    pgliteDir: env.PGLITE_DIR?.trim() || null,
    jwtSecret: new TextEncoder().encode(secret || randomBytes(32).toString("hex")),
    sessionTtlMs: 7 * 24 * 3_600_000,
    nonceTtlMs: 5 * 60_000,
    cookieSecure: production,
    appDomain: env.APP_DOMAIN?.trim() || "localhost",
    webOrigin: env.WEB_ORIGIN?.trim() || "http://localhost:3000",
    chain,
    network: ["preprod", "preview", "mainnet"].includes(network) ? network : "preprod",
    qrMaxAgeMs: 30_000,
    qrSkewMs: 5_000,
    redemptionTtlMs: 5 * 60_000,
    seedDemo: env.CARROT_SEED_DEMO === "1",
    production,
  };
}
