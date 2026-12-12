// L4.3: sign in with a wallet. Signatures are real (MeshWallet, CIP-8).
import { MeshWallet } from "@meshsdk/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { parseAddress } from "../src/common/address.js";
import { makeApp, type TestApp } from "./helpers.js";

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

  it("GET /me without a session → 401", async () => {
    await t.http.get("/me").expect(401);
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

  it("social login with an email already linked to another wallet → 409", async () => {
    const a = await signIn(alice, undefined, { loginType: "social", email: "alice@carrot.test" });
    expect(a.res.status).toBe(200);
    const m = await signIn(mallory, undefined, { loginType: "social", email: "alice@carrot.test" });
    expect(m.res.status).toBe(409);
  });

  it("the same wallet signing in again reuses its user", async () => {
    const first = await signIn();
    const second = await signIn();
    expect(second.res.body.id).toBe(first.res.body.id);
  });
});
