// L4.12: the chain provider through the API, with the key of whoever runs it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProviderController } from "../src/chain/provider.controller.js";
import { pickProvider, providerCandidates, type ProviderUpstream, realClientOptions } from "../src/chain/real-client.js";
import { makeApp, type TestApp } from "./helpers.js";

const options = (env: Record<string, string>) => realClientOptions(env, "preprod");
const KEYS = { BLOCKFROST_PROJECT_ID: "preprodabc", DEMETER_API_KEY: "dmtr1", KOIOS_API_KEY: " Bearer jwt " };

describe("provider key", () => {
  it("takes a key of Blockfrost, Demeter or Koios, and always ends in Koios without a key", () => {
    expect(providerCandidates(options(KEYS)).map(({ name, url, headers }) => [name, url, headers])).toEqual([
      ["Blockfrost", "https://cardano-preprod.blockfrost.io/api/v0", { project_id: "preprodabc" }],
      ["Demeter", "https://cardano-preprod.blockfrost-m1.dmtr.host/api/v0", { project_id: "dmtr1" }],
      ["Koios", "https://preprod.koios.rest/api/v1", { authorization: "Bearer jwt" }],
      ["Koios without a key", "https://preprod.koios.rest/api/v1", {}],
    ]);
  });

  it("tries the next one when a key is refused, and says so", async () => {
    const refusing = (...hosts: string[]) =>
      vi.fn<typeof fetch>(async (url) => new Response("", { status: hosts.some((h) => String(url).includes(h)) ? 403 : 200 }));
    const pick = async (env: Record<string, string>, request: typeof fetch) => {
      const warnings: string[] = [];
      return { name: (await pickProvider(options(env), (m) => warnings.push(m), request)).name, warnings };
    };

    expect(await pick(KEYS, refusing())).toEqual({ name: "Blockfrost", warnings: [] });
    const second = await pick(KEYS, refusing("blockfrost.io"));
    expect(second.name).toBe("Demeter");
    expect(second.warnings).toEqual([expect.stringMatching(/Blockfrost .*refused the key/)]);
    expect((await pick(KEYS, refusing("blockfrost.io", "dmtr.host"))).name).toBe("Koios");
    const none = await pick(KEYS, refusing("blockfrost.io", "dmtr.host", "koios"));
    expect(none.name).toBe("Koios without a key");
    expect(none.warnings).toHaveLength(3);
    expect(none.warnings.join()).not.toMatch(/preprodabc|dmtr1|jwt/);

    expect((await pick({ ...KEYS, BLOCKFROST_PROJECT_ID: "mainnetabc" }, refusing())).name).toBe("Demeter");
    expect((await pick({}, refusing("koios"))).name).toBe("Koios without a key");
  });

  it("keeps a provider that is down for a moment", async () => {
    const warn = vi.fn();
    expect((await pickProvider(options(KEYS), warn, async () => new Response("", { status: 503 }))).name).toBe("Blockfrost");
    expect((await pickProvider(options(KEYS), warn, async () => Promise.reject(new TypeError("fetch failed")))).name).toBe("Blockfrost");
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("chain/provider", () => {
  let t: TestApp;
  const provider = vi.fn<typeof fetch>();
  /** The app's tests run on the mock chain: put a public provider in its place. */
  const use = (env: Record<string, string>) => {
    (t.app.get(ProviderController) as unknown as { upstream: ProviderUpstream }).upstream = providerCandidates(options(env))[0]!;
  };
  const sent = () => {
    const [url, init] = provider.mock.lastCall!;
    return { url: String(url), init: init!, headers: init!.headers as Record<string, string> };
  };

  beforeEach(async () => {
    t = await makeApp();
    use({});
    provider.mockReset().mockImplementation(async () => Response.json([{ epoch_no: 331 }]));
    vi.stubGlobal("fetch", provider);
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    await t.close();
  });

  it("forwards a query with the server's key, never the browser's headers", async () => {
    const r = await t.http.get("/chain/provider/epoch_params?_epoch_no=331").set("authorization", "Bearer undefined").expect(200);
    expect(r.body).toEqual([{ epoch_no: 331 }]);
    expect(sent().url).toBe("https://preprod.koios.rest/api/v1/epoch_params?_epoch_no=331");
    expect(sent().headers.authorization).toBeUndefined();

    use({ DEMETER_API_KEY: "dmtr1" });
    await t.http.get("/chain/provider/addresses/addr_test1abc/utxos?page=1").expect(200);
    expect(sent().url).toBe("https://cardano-preprod.blockfrost-m1.dmtr.host/api/v0/addresses/addr_test1abc/utxos?page=1");
    expect(sent().headers.project_id).toBe("dmtr1");
  });

  it("forwards JSON and signed transactions, and keeps the provider's status", async () => {
    await t.http.post("/chain/provider/tx_info").send({ _tx_hashes: ["aa"] }).expect(200);
    expect(sent().init.body).toBe('{"_tx_hashes":["aa"]}');

    const tx = Buffer.from([0x84, 0xa4, 0x00]);
    provider.mockImplementation(async () => Response.json("ab".repeat(32), { status: 202 }));
    const r = await t.http.post("/chain/provider/submittx").set("content-type", "application/cbor").send(tx).expect(202);
    expect(r.body).toBe("ab".repeat(32));
    expect([...(sent().init.body as Uint8Array)]).toEqual([...tx]);
    expect(sent().headers["content-type"]).toBe("application/cbor");

    use({ BLOCKFROST_PROJECT_ID: "preprodabc" });
    await t.http.post("/chain/provider/tx/submit").set("content-type", "application/cbor").send(tx).expect(202);
    expect(sent().url).toBe("https://cardano-preprod.blockfrost.io/api/v0/tx/submit");

    provider.mockImplementation(async () => new Response("slow down", { status: 429 }));
    await t.http.get("/chain/provider/blocks/latest").expect(429);
  });

  it("shares what pages show for some seconds, never failures nor what builds a transaction", async () => {
    const read = (route: string) => t.http.post(`/chain/provider/${route}`).send({ _addresses: ["addr_test1abc"] });
    provider.mockImplementationOnce(async () => new Response("slow down", { status: 429 }));
    await read("shared/address_info").expect(429);
    await read("shared/address_info").expect(200);
    await read("shared/address_info").expect(200);
    expect(provider).toHaveBeenCalledTimes(2);
    expect(sent().url).toBe("https://preprod.koios.rest/api/v1/address_info");
    await t.http.post("/chain/provider/shared/address_info").send({ _addresses: ["addr_test1other"] }).expect(200);
    expect(provider).toHaveBeenCalledTimes(3);

    await read("address_info").expect(200);
    await read("address_info").expect(200);
    expect(provider).toHaveBeenCalledTimes(5);
    for (let i = 0; i < 2; i++) await t.http.post("/chain/provider/shared/tx_info").send({ _tx_hashes: ["aa"] }).expect(200);
    expect(provider).toHaveBeenCalledTimes(7);
    await t.http.get("/chain/provider/shared/pool_list").expect(404);
  });

  it("refuses other routes and reports a provider that is down", async () => {
    await t.http.get("/chain/provider/pool_list").expect(404);
    await t.http.get("/chain/provider/blocks/latest").expect(404);
    await t.http.get("/chain/provider/..%2F..%2Fsecret").expect(400);
    expect(provider).not.toHaveBeenCalled();
    provider.mockRejectedValue(new TypeError("fetch failed"));
    await t.http.get("/chain/provider/tip").expect(502);
  });
});

it("chain/provider is off in mock mode", async () => {
  const t = await makeApp();
  await t.http.get("/chain/provider/tip").expect(404);
  await t.close();
});
