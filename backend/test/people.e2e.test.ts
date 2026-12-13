// Adding staff without key hashes: find a Carrot user by verified email, or send
// an invite link that fills in their wallet when they accept it.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { users } from "../src/db/schema.js";
import { ALICE, BOB, HOUR, makeApp, ORG, pkhOf, type TestApp } from "./helpers.js";

let t: TestApp;
beforeEach(async () => {
  t = await makeApp();
  await t.db.insert(users).values({
    email: "juan@example.com",
    displayName: "Juan",
    walletAddress: "addr_test1juan",
    walletPkh: ALICE,
    loginType: "social",
    emailVerified: true,
  });
});
afterEach(() => t.close());

describe("find staff by email", () => {
  it("needs a session", async () => {
    await t.http.post("/users/lookup").send({ email: "juan@example.com" }).expect(401);
  });

  it("returns the wallet of a Carrot user, ignoring case and spaces", async () => {
    const org = await t.as(ORG);
    const r = await org.post("/users/lookup").send({ email: "  Juan@Example.com " }).expect(200);
    expect(r.body).toEqual({ walletPkh: ALICE, displayName: "Juan", email: "juan@example.com" });
  });

  it("answers 404 with a helpful message for unknown emails", async () => {
    const org = await t.as(ORG);
    const r = await org.post("/users/lookup").send({ email: "nobody@example.com" }).expect(404);
    expect(r.body.message).toMatch(/invite link/);
  });

  // Social sign-in sends the email from the browser: anyone can claim any email.
  // An unverified email must never lead an organizer to a stranger's wallet.
  it("never returns a user whose email is not verified", async () => {
    await t.db.insert(users).values({
      email: "maria@example.com",
      displayName: "Maria",
      walletAddress: "addr_test1mallory",
      walletPkh: BOB,
      loginType: "social",
    });
    const org = await t.as(ORG);
    const r = await org.post("/users/lookup").send({ email: "maria@example.com" }).expect(404);
    expect(r.body.message).toMatch(/invite link/);
  });

  it("finds the verified owner even when someone else claimed the same email unverified", async () => {
    await t.db.insert(users).values({
      email: "juan@example.com",
      displayName: "Not Juan",
      walletAddress: "addr_test1mallory",
      walletPkh: pkhOf("f"),
      loginType: "social",
    });
    const org = await t.as(ORG);
    const r = await org.post("/users/lookup").send({ email: "juan@example.com" }).expect(200);
    expect(r.body.walletPkh).toBe(ALICE);
  });

  it("rejects text that is not an email", async () => {
    const org = await t.as(ORG);
    await org.post("/users/lookup").send({ email: "juan" }).expect(400);
  });
});

describe("staff invite links", () => {
  it("the organizer creates an invite and it starts pending", async () => {
    const org = await t.as(ORG);
    const { body } = await org.post("/invites").send({ role: "Door" }).expect(201);
    expect(body.token).toMatch(/^[A-Za-z0-9_-]{20,}$/);
    const view = await t.http.get(`/invites/${body.token}`).expect(200);
    expect(view.body).toMatchObject({ role: "Door", status: "pending", inviterPkh: ORG });
    expect(view.body.walletPkh).toBeUndefined();
  });

  it("the invited person accepts and the organizer sees their wallet", async () => {
    const org = await t.as(ORG);
    const { body } = await org.post("/invites").send({ role: "Bar" }).expect(201);
    const juan = await t.as(ALICE);
    await juan.post(`/invites/${body.token}/accept`).send({}).expect(200);
    const r = await org.get(`/invites/${body.token}/result`).expect(200);
    expect(r.body).toMatchObject({ status: "accepted", walletPkh: ALICE });
    // accepting twice is fine for the same person
    await juan.post(`/invites/${body.token}/accept`).send({}).expect(200);
  });

  it("the organizer never sees an unverified email as the name of who accepted", async () => {
    await t.db.insert(users).values({ email: "boss@example.com", walletAddress: "addr_test1bob", walletPkh: BOB, loginType: "social" });
    const org = await t.as(ORG);
    const { body } = await org.post("/invites").send({}).expect(201);
    await (await t.as(BOB)).post(`/invites/${body.token}/accept`).send({}).expect(200);
    const r = await org.get(`/invites/${body.token}/result`).expect(200);
    expect(r.body).toMatchObject({ status: "accepted", walletPkh: BOB, displayName: null });
  });

  it("only one person can accept an invite", async () => {
    const org = await t.as(ORG);
    const { body } = await org.post("/invites").send({}).expect(201);
    await (await t.as(ALICE)).post(`/invites/${body.token}/accept`).send({}).expect(200);
    const r = await (await t.as(BOB)).post(`/invites/${body.token}/accept`).send({}).expect(409);
    expect(r.body.message).toMatch(/already accepted/);
  });

  it("the organizer can't accept their own invite", async () => {
    const org = await t.as(ORG);
    const { body } = await org.post("/invites").send({}).expect(201);
    await org.post(`/invites/${body.token}/accept`).send({}).expect(422);
  });

  it("only the organizer sees who accepted", async () => {
    const org = await t.as(ORG);
    const { body } = await org.post("/invites").send({}).expect(201);
    await (await t.as(BOB)).get(`/invites/${body.token}/result`).expect(403);
  });

  it("invites expire after 7 days", async () => {
    const org = await t.as(ORG);
    const { body } = await org.post("/invites").send({}).expect(201);
    t.advance(7 * 24 * HOUR + 1);
    expect((await t.http.get(`/invites/${body.token}`).expect(200)).body.status).toBe("expired");
    await (await t.as(ALICE)).post(`/invites/${body.token}/accept`).send({}).expect(410);
  });

  it("unknown invites answer 404", async () => {
    await t.http.get("/invites/does-not-exist-000000000").expect(404);
  });
});
