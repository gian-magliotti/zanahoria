// L4.3: sign in with a wallet. Signatures are real (MeshWallet, CIP-8).
import { MeshWallet } from "@meshsdk/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { eq } from "drizzle-orm";
import { parseAddress } from "../src/common/address.js";
import { users } from "../src/db/schema.js";
import { makeApp, pkhOf, type TestApp } from "./helpers.js";

async function wallet() {
  const w = new MeshWallet({ networkId: 0, key: { type: "mnemonic", words: MeshWallet.brew() as string[] } });
  await w.init();
  return { w, address: await w.getChangeAddress() };
}

const hex = (s: string) => Buffer.from(s, "utf8").toString("hex");

describe("wallet auth", () => {
  let t: TestApp;
  let alice: Awaited<ReturnType<typeof wallet>>;
  let mallory: Awaited<ReturnType<typeof wallet>>;

  beforeAll(async () => {
    t = await makeApp();
    alice = await wallet();
    mallory = await wallet();
  });
  afterAll(() => t.close());

  async function signIn(w = alice, agent = request.agent(t.app.getHttpServer()), extra: Record<string, unknown> = {}) {
    const n = await agent.post("/auth/nonce").send({ address: w.address }).expect(201);
    const sig = await w.w.signData(hex(n.body.message), w.address);
    return { agent, nonce: n.body, sig, res: await agent.post("/auth/verify").send({ address: w.address, nonce: n.body.nonce, ...sig, ...extra }) };
  }

  it("the address parser gets the same key hash as Mesh", () => {
    const parsed = parseAddress(alice.address)!;
    expect(parsed.bech32).toBe(alice.address);
    expect(parseAddress(parsed.hex)!.bech32).toBe(alice.address);
    expect(parsed.paymentKeyHash).toMatch(/^[0-9a-f]{56}$/);
  });

  it("nonce → signData → verify gives a session and /me works", async () => {
    const { agent, nonce, res } = await signIn();
    expect(nonce.message).toContain(alice.address);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ walletAddress: alice.address, walletPkh: parseAddress(alice.address)!.paymentKeyHash, loginType: "extension" });
    expect(res.headers["set-cookie"]?.[0]).toMatch(/carrot_session=.*HttpOnly/i);
    const me = await agent.get("/me").expect(200);
    expect(me.body.id).toBe(res.body.id);
  });

  it("GET /me without a session answers that there is nobody, not an error", async () => {
    expect((await t.http.get("/me").expect(200)).text).toBe("");
  });

  it("a reused nonce → 401", async () => {
    const { agent, nonce, sig } = await signIn();
    await agent.post("/auth/verify").send({ address: alice.address, nonce: nonce.nonce, ...sig }).expect(401);
  });

  it("an expired nonce → 401", async () => {
    const n = await t.http.post("/auth/nonce").send({ address: alice.address }).expect(201);
    const sig = await alice.w.signData(hex(n.body.message), alice.address);
    t.advance(6 * 60_000);
    await t.http.post("/auth/verify").send({ address: alice.address, nonce: n.body.nonce, ...sig }).expect(401);
  });

  it("a signature from another wallet → 401", async () => {
    const n = await t.http.post("/auth/nonce").send({ address: alice.address }).expect(201);
    const sig = await mallory.w.signData(hex(n.body.message), mallory.address);
    await t.http.post("/auth/verify").send({ address: alice.address, nonce: n.body.nonce, ...sig }).expect(401);
  });

  it("a nonce issued for another address → 401", async () => {
    const n = await t.http.post("/auth/nonce").send({ address: alice.address }).expect(201);
    const sig = await mallory.w.signData(hex(n.body.message), mallory.address);
    await t.http.post("/auth/verify").send({ address: mallory.address, nonce: n.body.nonce, ...sig }).expect(401);
  });

  it("two concurrent verifies of the same nonce: exactly one wins", async () => {
    const n = await t.http.post("/auth/nonce").send({ address: alice.address }).expect(201);
    const sig = await alice.w.signData(hex(n.body.message), alice.address);
    const body = { address: alice.address, nonce: n.body.nonce, ...sig };
    const results = await Promise.all([t.http.post("/auth/verify").send(body), t.http.post("/auth/verify").send(body)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 401]);
  });

  it("a mainnet address on a preprod deployment → 401 (wrong network)", async () => {
    const main = new MeshWallet({ networkId: 1, key: { type: "mnemonic", words: MeshWallet.brew() as string[] } });
    await main.init();
    const res = await t.http.post("/auth/nonce").send({ address: await main.getChangeAddress() }).expect(401);
    expect(res.body.message).toMatch(/network/);
  });

  // The social email comes from the browser and the backend can't verify it:
  // it is stored as unverified, can't be looked up and blocks nobody.
  it("a social email is stored unverified and can't be found by the organizer", async () => {
    const m = await signIn(mallory, undefined, { loginType: "social", email: "victim@carrot.test" });
    expect(m.res.status).toBe(200);
    const [row] = await t.db.select().from(users).where(eq(users.walletPkh, parseAddress(mallory.address)!.paymentKeyHash!));
    expect(row).toMatchObject({ email: "victim@carrot.test", emailVerified: false });
    const org = await t.as(pkhOf("a"));
    await org.post("/users/lookup").send({ email: "victim@carrot.test" }).expect(404);
  });

  it("someone who claimed an email first doesn't lock its real owner out (no 409)", async () => {
    const [squatter, owner] = [await wallet(), await wallet()];
    const m = await signIn(squatter, undefined, { loginType: "social", email: "owner@carrot.test" });
    expect(m.res.status).toBe(200);
    const o = await signIn(owner, undefined, { loginType: "social", email: "owner@carrot.test" });
    expect(o.res.status).toBe(200);
    expect(o.res.body).toMatchObject({ walletPkh: parseAddress(owner.address)!.paymentKeyHash, email: "owner@carrot.test" });
  });

  it("a social sign-in can't take over an email that is already verified", async () => {
    await t.db.insert(users).values({
      email: "verified@carrot.test",
      walletAddress: "addr_test1verified",
      walletPkh: pkhOf("9"),
      loginType: "social",
      emailVerified: true,
    });
    const m = await signIn(mallory, undefined, { loginType: "social", email: "verified@carrot.test" });
    expect(m.res.status).toBe(200);
    const org = await t.as(pkhOf("a"));
    const r = await org.post("/users/lookup").send({ email: "verified@carrot.test" }).expect(200);
    expect(r.body.walletPkh).toBe(pkhOf("9"));
  });

  it("the same wallet signing in again reuses its user", async () => {
    const first = await signIn();
    const second = await signIn();
    expect(second.res.body.id).toBe(first.res.body.id);
  });
});
