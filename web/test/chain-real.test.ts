// @vitest-environment node
// L4.12: real browser CarrotClient wiring (NEXT_PUBLIC_CARROT_CHAIN=real).
import { afterEach, describe, expect, it, vi } from "vitest";
import { BlueprintMissingError, ValidationError } from "zanahoria-shared";
import {
  applyWalletSignature,
  initRealBrowserClient,
  resetRealClient,
  setBrowserWallet,
  waitForTx,
} from "@/lib/chain";

const SAMPLE_DEPLOYMENT = {
  network: "preprod" as const,
  networkId: 0 as const,
  settings: {
    seedUtxo: { txHash: "aa".repeat(32), outputIndex: 0 },
    authKeyHash: "11".repeat(28),
    applyDelay: 0,
  },
  referenceScripts: {},
  escrowStakeRegistered: false,
};

afterEach(() => {
  resetRealClient();
  vi.restoreAllMocks();
});

describe("real browser chain client (L4.12)", () => {
  it("passes full signed txs (CBOR 0x84...) straight through applyWalletSignature", async () => {
    const fullTx = "84a40080018002000300a0f5f6";
    expect(await applyWalletSignature("84a40080018002000300a0f5f6", fullTx)).toBe(fullTx);
  });

  it.each(["koios", "blockfrost"] as const)("reads the chain through our API when it uses %s", async (providerKind) => {
    const { createBlockfrostProvider, createCarrotProvider, hasBundledBlueprint } = await import("zanahoria-off-chain");
    if (!hasBundledBlueprint()) return;
    const proto = Object.getPrototypeOf(
      providerKind === "koios"
        ? createCarrotProvider({ kind: "koios", network: "preprod", token: "" })
        : createBlockfrostProvider("http://x"),
    );
    const asked: string[] = [];
    vi.spyOn(proto, "fetchAddressUTxOs").mockImplementation(async function (this: unknown) {
      asked.push((this as { _axiosInstance: { defaults: { baseURL: string } } })._axiosInstance.defaults.baseURL);
      return [];
    });
    const client = await initRealBrowserClient({ deployment: SAMPLE_DEPLOYMENT, providerKind, network: "preprod" });
    await client.listEvents();
    expect(asked[0]).toBe("http://localhost:3000/api/chain/provider");
  });

  it("waits until a sent transaction is in a block", async () => {
    const { createCarrotProvider } = await import("zanahoria-off-chain");
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({ network: "preprod", deployment: SAMPLE_DEPLOYMENT, provider: "koios" }));
    const proto = Object.getPrototypeOf(createCarrotProvider({ kind: "koios", network: "preprod", token: "" }));
    const lookup = vi.spyOn(proto, "fetchUTxOs").mockRejectedValueOnce(new Error("not indexed")).mockResolvedValueOnce([]).mockResolvedValue([{}]);
    expect(await waitForTx("ab".repeat(32), 1_000, 1)).toBe(true);
    expect(lookup).toHaveBeenCalledTimes(3);

    lookup.mockReset().mockResolvedValue([]);
    expect(await waitForTx("ab".repeat(32), 20, 5)).toBe(false);
  });

  it("constructs a real Koios CarrotClient (or throws BlueprintMissingError when plutus.json is absent)", async () => {
    setBrowserWallet(null);
    const { hasBundledBlueprint } = await import("zanahoria-off-chain");
    if (!hasBundledBlueprint()) {
      await expect(
        initRealBrowserClient({
          deployment: SAMPLE_DEPLOYMENT,
          providerKind: "koios",
          network: "preprod",
        }),
      ).rejects.toThrow(BlueprintMissingError);
      return;
    }

    const client = await initRealBrowserClient({
      deployment: SAMPLE_DEPLOYMENT,
      providerKind: "koios",
      network: "preprod",
    });
    expect(typeof client.getPlatformConfig).toBe("function");
    expect(typeof client.buyTicket).toBe("function");
    expect(typeof client.updateVouchers).toBe("function");
    // Read-only client without a connected wallet rejects tx builds clearly
    await expect(client.distribute("aa".repeat(28))).rejects.toThrow(ValidationError);
  });

  // Last: it loads the modules again.
  it("shows what others read a moment ago, but builds with the chain as it is now", async () => {
    vi.stubEnv("NEXT_PUBLIC_CARROT_CHAIN", "real");
    vi.resetModules();
    const web = await import("@/lib/chain");
    const { createCarrotProvider, hasBundledBlueprint } = await import("zanahoria-off-chain");
    if (!hasBundledBlueprint()) return;
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({ network: "preprod", deployment: SAMPLE_DEPLOYMENT, provider: "koios" }));
    const proto = Object.getPrototypeOf(createCarrotProvider({ kind: "koios", network: "preprod", token: "" }));
    const asked: string[] = [];
    vi.spyOn(proto, "fetchAddressUTxOs").mockImplementation(async function (this: unknown) {
      asked.push((this as { _axiosInstance: { defaults: { baseURL: string } } })._axiosInstance.defaults.baseURL);
      return [];
    });
    vi.spyOn(proto, "submitTx").mockResolvedValue("ab".repeat(32));
    const last = () => asked.at(-1);

    await web.chain.getEvent("aa".repeat(28));
    expect(last()).toBe("http://localhost:3000/api/chain/provider/shared");
    web.setBrowserWallet({ getChangeAddress: async () => "", getUtxos: async () => [] });
    await web.chain.buyTicket("aa".repeat(28), { pkh: "bb".repeat(28), address: "" }).catch(() => {});
    expect(last()).toBe("http://localhost:3000/api/chain/provider");
    // Whoever just did something has to see it.
    await web.chain.submit("84");
    await web.chain.getEvent("aa".repeat(28));
    expect(last()).toBe("http://localhost:3000/api/chain/provider");
    vi.unstubAllEnvs();
  });
});
