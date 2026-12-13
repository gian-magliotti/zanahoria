// L4.4: events and staff profiles, checked against the chain.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ALICE, BAR, createEvent, DOOR, makeApp, ORG, pkhOf, type TestApp } from "./helpers.js";

describe("events & staff", () => {
  let t: TestApp;
  beforeEach(async () => {
    t = await makeApp();
  });
  afterEach(() => t.close());

  it("POST /events fails if the event is not on-chain", async () => {
    const org = await t.as(ORG);
    await org.post("/events").send({ eventPolicy: pkhOf("f"), name: "Ghost" }).expect(422);
  });

  it("POST /events fails if the session is not the on-chain organizer", async () => {
    const { eventPolicy } = await createEvent(t);
    const alice = await t.as(ALICE);
    await alice.post("/events").send({ eventPolicy, name: "Mine now" }).expect(403);
  });

  it("POST /events registers once, then 409", async () => {
    const { eventPolicy } = await createEvent(t);
    const org = await t.as(ORG);
    const res = await org.post("/events").send({ eventPolicy, name: "Carrot Night", location: "MdP" }).expect(201);
    expect(res.body).toMatchObject({ name: "Carrot Night", onChain: true, status: "OnSale", ticketPrice: "10000000", soldCount: 0 });
    await org.post("/events").send({ eventPolicy, name: "Again" }).expect(409);
  });

  it("GET /events merges display data and on-chain state; unregistered events still show", async () => {
    const a = await createEvent(t);
    await createEvent(t);
    const org = await t.as(ORG);
    await org.post("/events").send({ eventPolicy: a.eventPolicy, name: "Named" }).expect(201);
    await t.client.submit((await t.client.buyTicket(a.eventPolicy, { pkh: ALICE, address: "x" })).unsignedTxHex);
    const list = await t.http.get("/events").expect(200);
    expect(list.body).toHaveLength(2);
    const named = list.body.find((e: { eventPolicy: string }) => e.eventPolicy === a.eventPolicy);
    expect(named).toMatchObject({ name: "Named", soldCount: 1, ticketSales: "10000000" });
    await t.http.get(`/events/${pkhOf("9")}`).expect(404);
  });

  it("staff profiles: organizer only, PKH must be in the on-chain staff", async () => {
    const { eventPolicy } = await createEvent(t);
    const org = await t.as(ORG);
    await org.put(`/events/${eventPolicy}/staff/${DOOR}`).send({ displayName: "Juana", role: "door" }).expect(422); // not registered yet
    await org.post("/events").send({ eventPolicy, name: "N" }).expect(201);
    const res = await org.put(`/events/${eventPolicy}/staff/${DOOR}`).send({ displayName: "Juana", role: "door" }).expect(200);
    expect(res.body.staff.find((s: { pkh: string }) => s.pkh === DOOR)).toMatchObject({ displayName: "Juana", role: "door" });
    await org.put(`/events/${eventPolicy}/staff/${ALICE}`).send({ displayName: "X", role: "y" }).expect(422);
    const alice = await t.as(ALICE);
    await alice.put(`/events/${eventPolicy}/staff/${BAR}`).send({ displayName: "X", role: "y" }).expect(403);
  });

  it("GET /events/:policy/staff/me → what the member earns so far", async () => {
    const { eventPolicy } = await createEvent(t);
    await t.client.submit((await t.client.buyTicket(eventPolicy, { pkh: ALICE, address: "x" })).unsignedTxHex);
    const door = await t.as(DOOR);
    const res = await door.get(`/events/${eventPolicy}/staff/me`).expect(200);
    expect(res.body).toMatchObject({ active: true, bp: 2_000, soldCount: 1, maxTickets: 5, expectedShare: "2000000" });
    const alice = await t.as(ALICE);
    await alice.get(`/events/${eventPolicy}/staff/me`).expect(403);
    await alice.get(`/events/${"ff".repeat(28)}/staff/me`).expect(404);
  });

  it("GET /events/mine splits organizing and staffing", async () => {
    await createEvent(t);
    const door = await t.as(DOOR);
    const res = await door.get("/events/mine").expect(200);
    expect(res.body.organizing).toHaveLength(0);
    expect(res.body.staffing).toHaveLength(1);

    // Absent: nothing to scan there any more, and the page can say why.
    const { eventPolicy } = res.body.staffing[0];
    await t.client.submit((await t.client.markAbsent(eventPolicy, DOOR)).unsignedTxHex);
    t.advance(60_000);
    expect((await door.get("/events/mine").expect(200)).body.staffing).toHaveLength(0);
    expect((await door.get(`/events/${eventPolicy}/staff/me`).expect(200)).body).toMatchObject({ active: false, expectedShare: "0" });
  });
});
