// L4.6: voucher redemption (D-16). The bartender scans a QR on the guest's
// phone; the guest approves (signs) on their phone; the bartender co-signs and
// submits. The backend only relays the bytes: the validators decide.
import { api } from "zanahoria-shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { bodyHashOf } from "../src/redemptions/redemptions.js";
import { ALICE, BAR, BOB, createEvent, DOOR, makeApp, run, signerOf, type TestApp } from "./helpers.js";

describe("redemption by scanning the guest's QR", () => {
  let t: TestApp;
  let policy: string;
  let number: number;
  beforeEach(async () => {
    t = await makeApp();
    policy = (await createEvent(t)).eventPolicy;
    number = (await run(t, t.client.buyTicket(policy, { pkh: ALICE, address: "x" }))).number;
  });
  afterEach(() => t.close());

  const code = async (amount = 1, n = number, p = policy) =>
    api.redeemCode(amount, await t.client.createTicketQr(signerOf((await t.client.getTicket(p, n))!.owner), p, n));
  // Returns the pending request so callers can chain `.expect(status)`.
  const scan = async (staff = BAR, c?: string) => {
    const agent = await t.as(staff);
    const body = { code: c ?? (await code()) };
    return { expect: (status: number) => agent.post(`/events/${policy}/redemptions/scan`).send(body).expect(status) };
  };

  it("bar scans → guest signs → bar takes and completes", async () => {
    const scanned = await (await scan()).expect(201);
    expect(scanned.body).toMatchObject({ status: "awaiting_owner", ownerPkh: ALICE, staffPkh: BAR, ticketNumber: number, amount: 1 });

    // The guest's phone finds the request for its ticket and signs it.
    const alice = await t.as(ALICE);
    const open = await alice.get(`/events/${policy}/tickets/${number}/redemptions`).expect(200);
    expect(open.body.map((r: { id: string }) => r.id)).toEqual([scanned.body.id]);
    const signed = await alice.post(`/redemptions/${scanned.body.id}/sign`).send({ unsignedTx: "84a4deadbeef", ownerWitness: "a100" }).expect(200);
    expect(signed.body).toMatchObject({ status: "pending", bodyHash: bodyHashOf("84a4deadbeef") });

    const bar = await t.as(BAR);
    const pending = await bar.get(`/events/${policy}/redemptions`).expect(200);
    expect(pending.body.map((r: { status: string }) => r.status)).toEqual(["pending"]);
    await bar.post(`/redemptions/${scanned.body.id}/take`).expect(200);
    await bar.post(`/redemptions/${scanned.body.id}/take`).expect(409);
    const done = await bar
      .post(`/redemptions/${scanned.body.id}/complete`)
      .send({ txHash: "f".repeat(64), bodyHash: bodyHashOf("84a4deadbeef") })
      .expect(200);
    expect(done.body).toMatchObject({ status: "submitted", txHash: "f".repeat(64) });
    // idempotent resend
    await bar.post(`/redemptions/${scanned.body.id}/complete`).send({ txHash: "f".repeat(64), bodyHash: "x".repeat(64) }).expect(200);
  });

  it("the bar sees the request while it waits for the guest, but cannot take it yet", async () => {
    const { body } = await (await scan()).expect(201);
    const bar = await t.as(BAR);
    const list = await bar.get(`/events/${policy}/redemptions`).expect(200);
    expect(list.body.map((r: { status: string }) => r.status)).toEqual(["awaiting_owner"]);
    await bar.post(`/redemptions/${body.id}/take`).expect(409);
  });

  it("only the ticket owner can sign, and only once", async () => {
    const { body } = await (await scan()).expect(201);
    const bob = await t.as(BOB);
    await bob.post(`/redemptions/${body.id}/sign`).send({ unsignedTx: "84a4" }).expect(403);
    await bob.get(`/events/${policy}/tickets/${number}/redemptions`).expect(403);
    const alice = await t.as(ALICE);
    await alice.post(`/redemptions/${body.id}/sign`).send({ unsignedTx: "84a4" }).expect(200);
    await alice.post(`/redemptions/${body.id}/sign`).send({ unsignedTx: "84a5" }).expect(409);
  });

  it("only active staff other than the owner can scan", async () => {
    await (await scan(BOB)).expect(403);
    await run(t, t.client.markAbsent(policy, BAR));
    await (await scan(BAR)).expect(403);
    // DOOR buys a ticket and cannot redeem it by scanning themselves
    const own = (await run(t, t.client.buyTicket(policy, { pkh: DOOR, address: "x" }))).number;
    await (await scan(DOOR, await code(1, own))).expect(422);
  });

  it("rejects bad codes: not a redeem code, more vouchers than left, another event's ticket", async () => {
    await (await scan(BAR, "hello")).expect(400);
    await (await scan(BAR, await code(99))).expect(422);
    const other = (await createEvent(t)).eventPolicy;
    const n2 = (await run(t, t.client.buyTicket(other, { pkh: ALICE, address: "x" }))).number;
    await (await scan(BAR, await code(1, n2, other))).expect(400);
  });

  it("tells the bar why a listed ticket, a cancelled event or a late scan can't be redeemed", async () => {
    await run(t, t.client.listTicket(policy, number, 1_000_000n));
    expect((await (await scan()).expect(422)).body.message).toMatch(/listed for resale/);
    await run(t, t.client.unlistTicket(policy, number));
    const ev = (await t.client.getEvent(policy))!;
    t.advance(ev.distributionDate - t.now());
    expect((await (await scan()).expect(422)).body.message).toMatch(/payout date/);
  });

  it("a cancelled event accepts no vouchers", async () => {
    await run(t, t.client.cancelEvent(policy));
    expect((await (await scan()).expect(422)).body.message).toMatch(/no longer accepts/);
  });

  it("an expired QR is rejected; an unsigned request expires → 410", async () => {
    const stale = await code();
    t.advance(60_000);
    await (await scan(BAR, stale)).expect(400);
    const { body } = await (await scan()).expect(201);
    t.advance(6 * 60_000);
    const alice = await t.as(ALICE);
    await alice.post(`/redemptions/${body.id}/sign`).send({ unsignedTx: "84a4" }).expect(410);
  });

  it("a request taken but never completed doesn't block the guest", async () => {
    const { body } = await (await scan()).expect(201);
    const alice = await t.as(ALICE);
    await alice.post(`/redemptions/${body.id}/sign`).send({ unsignedTx: "84a4deadbeef" }).expect(200);
    await (await t.as(BAR)).post(`/redemptions/${body.id}/take`).expect(200);
    t.advance(7 * 60_000);
    expect((await alice.get(`/redemptions/${body.id}`).expect(200)).body.status).toBe("expired");
    await (await scan()).expect(201);
  });

  it("the tx body changed between signatures → 409", async () => {
    const { body } = await (await scan()).expect(201);
    await (await t.as(ALICE)).post(`/redemptions/${body.id}/sign`).send({ unsignedTx: "84a4deadbeef" }).expect(200);
    const bar = await t.as(BAR);
    await bar.post(`/redemptions/${body.id}/take`).expect(200);
    await bar.post(`/redemptions/${body.id}/complete`).send({ txHash: "f".repeat(64), bodyHash: bodyHashOf("84a4cafe") }).expect(409);
  });

  it("the owner can decline a request; outsiders cannot read it", async () => {
    const { body } = await (await scan()).expect(201);
    await (await t.as(BOB)).get(`/redemptions/${body.id}`).expect(403);
    const alice = await t.as(ALICE);
    await alice.delete(`/redemptions/${body.id}`).expect(204);
    expect((await alice.get(`/redemptions/${body.id}`).expect(200)).body.status).toBe("cancelled");
  });
});

describe("redeem code format", () => {
  it("round-trips legacy and typed codes and rejects anything else", () => {
    expect(api.parseRedeemCode(api.redeemCode(2, "eyJhYmMi"))).toEqual({
      amount: 2,
      voucherCode: null,
      ticketQr: "eyJhYmMi",
    });
    expect(api.parseRedeemCode(api.redeemCode(2, "eyJhYmMi", "4452494e4b"))).toEqual({
      amount: 2,
      voucherCode: "4452494e4b",
      ticketQr: "eyJhYmMi",
    });
    expect(api.parseRedeemCode("eyJhYmMi")).toBeNull();
    expect(api.parseRedeemCode("carrot-redeem:0:abc")).toBeNull();
    expect(api.parseRedeemCode("carrot-redeem:x:abc")).toBeNull();
  });
});
