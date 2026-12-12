import { deserializeAddress, MeshWallet } from "@meshsdk/core";
import { describe, expect, it } from "vitest";
import type { PlatformConfig } from "zanahoria-shared/domain";

import {
  createProvider,
  resolveNetwork,
  topupOnDevnet,
  waitForTx,
  waitUntil,
} from "../node.js";
import { CarrotPlatform, launchPlatform } from "./platform.js";

const INDEXER_URL = (process.env.INDEXER_URL ?? "").trim();
const YACI_ADMIN_URL = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();
const hasDevnet = INDEXER_URL.length > 0;

describe.runIf(hasDevnet)("CarrotPlatform devnet integration (L3.4)", () => {
  it(
    "launches PlatformSettings, proposes feeBp + paused, rejects early apply, and applies after delay",
    async () => {
      const provider = createProvider({
        kind: "yaci",
        url: INDEXER_URL,
        adminUrl: YACI_ADMIN_URL,
      });
      const mnemonic = MeshWallet.brew() as string[];
      const wallet = new MeshWallet({
        networkId: 0,
        fetcher: provider,
        submitter: provider,
        key: { type: "mnemonic", words: mnemonic },
      });
      await wallet.init();

      const address = await wallet.getChangeAddress();
      await topupOnDevnet(provider, address, "10000");

      const { pubKeyHash } = deserializeAddress(address);
      const network = await resolveNetwork(
        {
          network: "preview",
          networkId: 0,
          provider: { kind: "yaci", url: INDEXER_URL, adminUrl: YACI_ADMIN_URL },
          mnemonic,
        },
        provider,
      );

      const initialConfig: PlatformConfig = {
        platformPkh: pubKeyHash,
        feeBp: 250,
        feeFixed: 500_000n,
        resaleFeeBp: 100,
        paused: false,
      };

      const launched = await launchPlatform({
        provider,
        wallet,
        network,
        config: initialConfig,
        applyDelay: 5_000,
      });
      await launched.built.sign();
      await launched.built.submit();
      await waitForTx(provider, launched.built.txHash, address);

      const platform = new CarrotPlatform({
        provider,
        wallet,
        network,
        deployment: launched.deployment,
      });
      expect(await platform.getPlatformConfig()).toEqual(initialConfig);

      const nextConfig: PlatformConfig = {
        ...initialConfig,
        feeBp: 400,
        paused: true,
      };
      const proposal = await platform.proposeConfig(nextConfig, undefined, 15_000);
      await proposal.built.sign();
      await proposal.built.submit();
      await waitForTx(provider, proposal.built.txHash, address);

      // Applying before applyAfter must fail
      await expect(platform.applyConfig(proposal.applyAfter - 10_000)).rejects.toThrow();

      await waitUntil(provider, proposal.applyAfter);
      const applied = await platform.applyConfig();
      await applied.sign();
      await applied.submit();
      await waitForTx(provider, applied.txHash, address);

      expect(await platform.getPlatformConfig()).toEqual(nextConfig);
    },
    180_000,
  );
});
