// L4.6: door check-ins.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ALICE, BAR, BOB, createEvent, DOOR, makeApp, ORG, run, signerOf, type TestApp } from "./helpers.js";

const signer = signerOf(ALICE);

describe("check-ins", () => {
  let t: TestApp;
  let policy: string;
  let number: number;
  beforeEach(async () => {
    t = await makeApp();
    policy = (await createEvent(t)).eventPolicy;
    number = (await run(t, t.client.buyTicket(policy, { pkh: ALICE, address: "x" }))).number;
  });
  afterEach(() => t.close());

  const qr = () => t.client.createTicketQr(signer, policy, number);

  it("a valid QR from active staff → 201; the same ticket again → 409", async () => {
    const door = await t.as(DOOR);
    const res = await door.post(`/events/${policy}/check-ins`).send({ qr: await qr() }).expect(201);
    expect(res.body).toMatchObject({ ticketNumber: number, staffPkh: DOOR });
    const again = await door.post(`/events/${policy}/check-ins`).send({ qr: await qr() }).expect(409);
    expect(again.body.message).toBe("already used");
  });

  it("two concurrent scans → exactly one 201", async () => {
    const [door, bar] = [await t.as(DOOR), await t.as(BAR)];
    const code = await qr();
    const res = await Promise.all([
      door.post(`/events/${policy}/check-ins`).send({ qr: code }),
      bar.post(`/events/${policy}/check-ins`).send({ qr: code }),
    ]);
    expect(res.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  it("absent or foreign staff → 403", async () => {
    await run(t, t.client.markAbsent(policy, DOOR));
    const door = await t.as(DOOR);
    await door.post(`/events/${policy}/check-ins`).send({ qr: await qr() }).expect(403);
    const bob = await t.as(BOB);
    await bob.post(`/events/${policy}/check-ins`).send({ qr: await qr() }).expect(403);
  });

  it("expired QR or QR of another event → 400", async () => {
    const door = await t.as(DOOR);
    const code = await qr();
    t.advance(60_000);
    const expired = await door.post(`/events/${policy}/check-ins`).send({ qr: code }).expect(400);
    expect(expired.body.message).toBe("expired");

    const other = (await createEvent(t, { staff: [{ pkh: DOOR, payment: { kind: "Percentage", bp: 100 } }] })).eventPolicy;
    const n2 = (await run(t, t.client.buyTicket(other, { pkh: ALICE, address: "x" }))).number;
    const foreign = await t.client.createTicketQr(signer, other, n2);
    await door.post(`/events/${policy}/check-ins`).send({ qr: foreign }).expect(400);
  });

  it("the QR signer is no longer the owner (resold) → 400", async () => {
    const code = await qr();
    await run(t, t.client.listTicket(policy, number, 1_000_000n));
    await run(t, t.client.buyResale(policy, number, { pkh: BOB, address: "y" }));
    const door = await t.as(DOOR);
    const res = await door.post(`/events/${policy}/check-ins`).send({ qr: code }).expect(400);
    expect(res.body.message).toBe("not_owner");
  });

  it("the ticket owner sees whether their ticket already got in", async () => {
    const alice = await t.as(ALICE);
    const before = await alice.get(`/events/${policy}/check-ins/${number}`).expect(200);
    expect(before.body).toEqual({ checkedIn: false, checkedInAt: null });
    const door = await t.as(DOOR);
    await door.post(`/events/${policy}/check-ins`).send({ qr: await qr() }).expect(201);
    const after = await alice.get(`/events/${policy}/check-ins/${number}`).expect(200);
    expect(after.body.checkedIn).toBe(true);
    expect(typeof after.body.checkedInAt).toBe("string");
  });

  it("someone else can't ask about a ticket that isn't theirs → 403", async () => {
    const bob = await t.as(BOB);
    await bob.get(`/events/${policy}/check-ins/${number}`).expect(403);
  });

  it("offline batch reports conflicts", async () => {
    const door = await t.as(DOOR);
    const code = await qr();
    const res = await door
      .post(`/events/${policy}/check-ins/batch`)
      .send({ items: [{ qr: code, scannedAt: t.now() }, { qr: code, scannedAt: t.now() }, { qr: "garbage-garbage", scannedAt: t.now() }] })
      .expect(200);
    expect(res.body.accepted).toHaveLength(1);
    expect(res.body.conflicts).toEqual([
      { index: 1, reason: "already used" },
      { index: 2, reason: "malformed" },
    ]);
  });

  it("organizer and staff can list check-ins, others cannot", async () => {
    const door = await t.as(DOOR);
    await door.post(`/events/${policy}/check-ins`).send({ qr: await qr() }).expect(201);
    const org = await t.as(ORG);
    expect((await org.get(`/events/${policy}/check-ins`).expect(200)).body).toHaveLength(1);
    const alice = await t.as(ALICE);
    await alice.get(`/events/${policy}/check-ins`).expect(403);
  });
});
