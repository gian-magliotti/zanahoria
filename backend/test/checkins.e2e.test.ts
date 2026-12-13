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

  describe("the code the guest's phone renews by itself", () => {
    const codeOf = async (pkh: string) =>
      (await (await t.as(pkh)).get(`/events/${policy}/check-ins/${number}/code`).expect(200)).body.qr as string;
    const scan = async (code: string) => (await t.as(DOOR)).post(`/events/${policy}/check-ins`).send({ qr: code });

    it("lets the owner in, once", async () => {
      await expect(scan(await codeOf(ALICE))).resolves.toMatchObject({ status: 201 });
      await expect(scan(await codeOf(ALICE))).resolves.toMatchObject({ status: 409 });
    });

    it("a screenshot stops working after a few seconds", async () => {
      const code = await codeOf(ALICE);
      t.advance(31_000);
      await expect(scan(code)).resolves.toMatchObject({ status: 400, body: { message: "expired" } });
    });

    it("someone who doesn't own the ticket gets a useless code", async () => {
      await expect(scan(await codeOf(BOB))).resolves.toMatchObject({ status: 400, body: { message: "not_owner" } });
    });

    it("stops working for whoever resold the ticket", async () => {
      const code = await codeOf(ALICE);
      await run(t, t.client.listTicket(policy, number, 1_000_000n));
      await run(t, t.client.buyResale(policy, number, { pkh: BOB, address: "y" }));
      await expect(scan(code)).resolves.toMatchObject({ status: 400, body: { message: "not_owner" } });
      await expect(scan(await codeOf(BOB))).resolves.toMatchObject({ status: 201 });
    });

    it("can't be edited to last longer or to open another ticket", async () => {
      const [head, event, n, issued, seal] = (await codeOf(ALICE)).split(".");
      const other = (await run(t, t.client.buyTicket(policy, { pkh: ALICE, address: "x" }))).number;
      const later = (parseInt(issued!, 36) + 1_000).toString(36);
      for (const code of [[head, event, n, later, seal], [head, event, other, issued, seal]]) {
        await expect(scan(code.join("."))).resolves.toMatchObject({ status: 400, body: { message: "not_owner" } });
      }
    });

    it("needs a session", async () => {
      await t.http.get(`/events/${policy}/check-ins/${number}/code`).expect(401);
    });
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

  it("a ticket that got in and is on sale is reported, so nobody buys it", async () => {
    const used = async () => (await t.http.get(`/events/${policy}/used-tickets`).expect(200)).body.numbers;
    await (await t.as(DOOR)).post(`/events/${policy}/check-ins`).send({ qr: await qr() }).expect(201);
    expect(await used()).toEqual([]);
    await run(t, t.client.listTicket(policy, number, 1_000_000n));
    expect(await used()).toEqual([number]);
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
