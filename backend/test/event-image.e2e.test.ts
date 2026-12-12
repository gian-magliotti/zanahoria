// Event photos: the organizer uploads one (instead of pasting a link); it is
// stored in Postgres (Render's free disk is wiped on restart) and served by the API.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ALICE, createEvent, makeApp, ORG, type TestApp } from "./helpers.js";

const PNG = Buffer.from(
  "89504e470d0a1a0a0000000d4948445200000001000000010806000000" + "1f15c4890000000d49444154789c6360000002000001e221bc330000000049454e44ae426082",
  "hex",
);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);

let t: TestApp;
let policy: string;
beforeEach(async () => {
  t = await makeApp();
  policy = (await createEvent(t)).eventPolicy;
  await (await t.as(ORG)).post("/events").send({ eventPolicy: policy, name: "Photo Night" }).expect(201);
});
afterEach(() => t.close());

const upload = (agent: Awaited<ReturnType<TestApp["as"]>>, contentType: string, bytes: Buffer) =>
  agent.put(`/events/${policy}/image`).send({ contentType, data: bytes.toString("base64") });

describe("event photo", () => {
  it("the organizer uploads a photo and the event points to it", async () => {
    const org = await t.as(ORG);
    const r = await upload(org, "image/png", PNG).expect(200);
    expect(r.body.imageUrl).toMatch(new RegExp(`/events/${policy}/image\\?v=\\d+$`));
    const img = await t.http.get(`/events/${policy}/image`).expect(200);
    expect(img.headers["content-type"]).toBe("image/png");
    expect(Buffer.from(img.body).equals(PNG)).toBe(true);
    expect((await t.http.get(`/events/${policy}`).expect(200)).body.imageUrl).toBe(r.body.imageUrl);
  });

  it("uploading again replaces the photo", async () => {
    const org = await t.as(ORG);
    await upload(org, "image/png", PNG).expect(200);
    await upload(org, "image/jpeg", JPEG).expect(200);
    expect((await t.http.get(`/events/${policy}/image`).expect(200)).headers["content-type"]).toBe("image/jpeg");
  });

  it("cover and ticket picture are stored apart", async () => {
    const org = await t.as(ORG);
    await upload(org, "image/png", PNG).expect(200);
    const r = await org.put(`/events/${policy}/image`).send({ kind: "ticket", contentType: "image/jpeg", data: JPEG.toString("base64") }).expect(200);
    expect(r.body.imageUrl).toContain(`/events/${policy}/image?v=`);
    expect(r.body.ticketImageUrl).toContain(`/events/${policy}/ticket-image?v=`);
    expect((await t.http.get(`/events/${policy}/image`).expect(200)).headers["content-type"]).toBe("image/png");
    expect((await t.http.get(`/events/${policy}/ticket-image`).expect(200)).headers["content-type"]).toBe("image/jpeg");
  });

  it("only the organizer can upload", async () => {
    await upload(await t.as(ALICE), "image/png", PNG).expect(403);
    await t.http.put(`/events/${policy}/image`).send({ contentType: "image/png", data: PNG.toString("base64") }).expect(401);
  });

  it("rejects files that are not the image they claim to be", async () => {
    const org = await t.as(ORG);
    await upload(org, "image/png", Buffer.from("<svg onload=alert(1)>")).expect(400);
    await upload(org, "image/svg+xml", PNG).expect(400);
  });

  it("rejects photos over 1 MB", async () => {
    const big = Buffer.concat([PNG.subarray(0, 8), Buffer.alloc(1_100_000, 1)]);
    await upload(await t.as(ORG), "image/png", big).expect(400);
  });

  it("an event without a photo answers 404", async () => {
    await t.http.get(`/events/${policy}/image`).expect(404);
  });
});
