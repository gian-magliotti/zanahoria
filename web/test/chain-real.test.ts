// @vitest-environment node
// L4.12: real browser CarrotClient wiring (NEXT_PUBLIC_CARROT_CHAIN=real).
import { afterEach, describe, expect, it, vi } from "vitest";
import { BlueprintMissingError, ValidationError } from "zanahoria-shared";
import {
  applyWalletSignature,
  initRealBrowserClient,
  resetRealClient,
  setBrowserWallet,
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

  it("rejects blockfrost mode without a project id", async () => {
    await expect(
      initRealBrowserClient({
        deployment: SAMPLE_DEPLOYMENT,
        providerKind: "blockfrost",
        blockfrostProjectId: "",
      }),
    ).rejects.toThrow(/NEXT_PUBLIC_BLOCKFROST_PROJECT_ID/);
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
      koiosApiKey: "test-koios-jwt",
    });
    expect(typeof client.getPlatformConfig).toBe("function");
    expect(typeof client.buyTicket).toBe("function");
    expect(typeof client.updateVouchers).toBe("function");
    // Read-only client without a connected wallet rejects tx builds clearly
    await expect(client.distribute("aa".repeat(28))).rejects.toThrow(ValidationError);
  });
});
