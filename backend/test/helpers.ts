import type { INestApplication } from "@nestjs/common";
import { createMockCarrotClient, type MockCarrotClient } from "zanahoria-off-chain";
import type { CreateEventInput, DataSigner } from "zanahoria-shared";
import request from "supertest";
import { createApp } from "../src/app.js";
import { MockChainLog } from "../src/chain/ticket-events.js";
import { loadConfig } from "../src/config.js";
import { type Db, migrateUp, openDb } from "../src/db/db.js";
import type { SignatureVerifier } from "../src/auth/verifier.js";

export const HOUR = 3_600_000;
export const T0 = Date.UTC(2026, 11, 11, 12);
export const pkhOf = (c: string) => c.repeat(56);

export interface TestApp {
  app: INestApplication;
  db: Db;
  mock: MockCarrotClient;
  client: ReturnType<MockChainLog["wrap"]>;
  log: MockChainLog;
  http: ReturnType<typeof request>;
  advance(ms: number): void;
  now(): number;
  /** A supertest agent with a dev-login session for `pkh`. */
  as(pkh: string): Promise<ReturnType<typeof request.agent>>;
  close(): Promise<void>;
}

export async function makeApp(opts: { verifier?: SignatureVerifier } = {}): Promise<TestApp> {
  let t = T0;
  const now = () => t;
  const handle = await openDb({ databaseUrl: null });
  await migrateUp(handle.db);
  const config = { ...loadConfig({ NODE_ENV: "test", CARDANO_NETWORK: "preprod" }), chain: "mock" as const };
  const mock = createMockCarrotClient({ now });
  const log = new MockChainLog();
  const client = log.wrap(mock);
  const app = await createApp(
    { config, db: handle.db, clock: now, client, eventSource: log, mockAdmin: mock, verifier: opts.verifier },
    { logger: false },
  );
  const server = app.getHttpServer();
  return {
    app,
    db: handle.db,
    mock,
    client,
    log,
    http: request(server),
    advance: (ms) => {
      t += ms;
    },
    now,
    async as(pkh) {
      const agent = request.agent(server);
      await agent.post("/auth/dev-login").send({ pkh }).expect(200);
      return agent;
    },
    async close() {
      await app.close();
      await handle.close();
    },
  };
}

export const ORG = pkhOf("a");
export const DOOR = pkhOf("b");
export const BAR = pkhOf("c");
export const ALICE = pkhOf("d");
export const BOB = pkhOf("e");

export function eventInput(now: number, patch: Partial<CreateEventInput> = {}): CreateEventInput {
  return {
    organizer: ORG,
    ticketPrice: 10_000_000n,
    maxResaleSurcharge: 2_000,
    resaleFee: 1_000,
    maxTickets: 5,
    vouchersPerTicket: 2,
    staff: [
      { pkh: DOOR, payment: { kind: "Percentage", bp: 2_000 } },
      { pkh: BAR, payment: { kind: "Percentage", bp: 1_000 } },
    ],
    eventDate: now + 24 * HOUR,
    distributionDate: now + 48 * HOUR,
    ...patch,
  };
}

/** Plans and submits a tx through the (wrapped) client. */
export async function run<T extends { unsignedTxHex: string }>(t: TestApp, p: Promise<T>): Promise<T & { txHash: string }> {
  const plan = await p;
  const txHash = await t.client.submit(plan.unsignedTxHex);
  return { ...plan, txHash };
}

export async function createEvent(t: TestApp, patch: Partial<CreateEventInput> = {}) {
  return run(t, t.client.createEvent(eventInput(t.now(), patch)));
}

/** CIP-8 signer stand-in: L3's mock checks that the signing key is the ticket owner. */
export const signerOf = (pkh: string): DataSigner => ({ signData: async () => ({ signature: "aa", key: pkh }) });
