// Mock-only dev bridge: the platform config stand-in is for the platform key only.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ALICE, createEvent, makeApp, run, type TestApp } from "./helpers.js";

const PLATFORM = "00".repeat(28); // L3 mock default platformPkh
const body = (patch: Record<string, unknown>) => ({ method: "setPlatformConfig", args: [patch] });

describe("dev bridge", () => {
  let t: TestApp;
  beforeEach(async () => {
    t = await makeApp();
  });
  afterEach(async () => t.close());

  it("platform changes need a session of the platform key", async () => {
    await t.http.post("/dev/platform").send(body({ paused: true })).expect(401);
    const alice = await t.as(ALICE);
    await alice.post("/dev/platform").send(body({ paused: true })).expect(403);
    expect((await t.client.getPlatformConfig()).paused).toBe(false);

    const admin = await t.as(PLATFORM);
    await admin.post("/dev/platform").send(body({ paused: true, platformPkh: ALICE })).expect(200);
    const cfg = await t.client.getPlatformConfig();
    expect(cfg.paused).toBe(true);
    expect(cfg.platformPkh).toBe(PLATFORM); // only fees and pause can change
  });

  it("ticket QR is signed for the session's wallet only", async () => {
    const { eventPolicy } = await createEvent(t);
    const { number } = await run(t, t.client.buyTicket(eventPolicy, { pkh: ALICE, address: "x" }));
    const alice = await t.as(ALICE);
    const res = await alice.post("/dev/ticket-qr").send({ policy: eventPolicy, number }).expect(200);
    const ok = await t.client.verifyTicketQr(res.body.qr, { now: t.now(), maxAgeMs: 30_000, skewMs: 5_000 });
    expect(ok.valid).toBe(true);
    await t.http.post("/dev/ticket-qr").send({ policy: eventPolicy, number }).expect(401);
  });

  it("only exposed CarrotClient methods can be called", async () => {
    await t.http.post("/dev/chain").send({ method: "verifyTicketQr", args: [] }).expect(400);
  });
});
