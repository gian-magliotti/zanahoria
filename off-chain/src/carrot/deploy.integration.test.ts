import { deserializeAddress, MeshWallet, output, TxBuilder } from "@meshsdk/core";
import { describe, expect, it } from "vitest";
import {
  ADA_CURRENCY,
  type CreateEventInput,
  type PlatformConfig,
} from "zanahoria-shared/domain";

import {
  createWalletFromEnv,
  resolveNetwork,
  topupOnDevnet,
  waitForTx,
} from "../node.js";
import { chainTime } from "../settings.js";
import { bundledBlueprint, hasBundledBlueprint, LANGUAGE_VERSION } from "./blueprint.js";
import { createCarrotClient } from "./client.js";
import { deployCarrot, GLOBAL_SCRIPT_KEYS } from "./deploy.js";
import { resolveScripts } from "./scripts.js";
import { alwaysFailReferenceAddress } from "./tx/payer.js";

const INDEXER_URL = (process.env.INDEXER_URL ?? "").trim();
const YACI_ADMIN_URL = (
  process.env.YACI_ADMIN_URL ?? "http://localhost:10000"
).trim();
const canRun = INDEXER_URL.length > 0 && hasBundledBlueprint();

describe.runIf(canRun)("deployCarrot + reference-script protection devnet integration", () => {
  it(
    "publishes global reference scripts to always-fail address and protects spendable ref-script UTxOs from coin selection",
    async () => {
      const mnemonic = MeshWallet.brew() as string[];
      const env = {
        network: "preview" as const,
        networkId: 0 as const,
        provider: { kind: "yaci" as const, url: INDEXER_URL, adminUrl: YACI_ADMIN_URL },
        mnemonic,
      };
      const { wallet, provider } = await createWalletFromEnv(env);
      const address = await wallet.getChangeAddress();
      const pkh = deserializeAddress(address).pubKeyHash;

      await topupOnDevnet(provider, address, "500");
      await topupOnDevnet(provider, address, "50");

      const network = await resolveNetwork(env, provider);
      const config: PlatformConfig = {
        platformPkh: pkh,
        feeBp: 250,
        feeFixed: 500_000n,
        resaleFeeBp: 100,
        paused: false,
      };

      // 1. Full deployCarrot on live devnet -> publishes all 5 reference scripts to always-fail
      const { deployment, actionsTaken } = await deployCarrot({
        provider,
        wallet,
        network,
        deploymentNetwork: "devnet",
        blueprint: bundledBlueprint,
        config,
        hooks: {
          waitForTx: (hash) => waitForTx(provider, hash, address),
        },
      });

      expect(actionsTaken.launchedSettings).toBe(true);
      expect(actionsTaken.deployedReferenceScripts).toHaveLength(GLOBAL_SCRIPT_KEYS.length);
      expect(actionsTaken.registeredEscrowStake).toBe(true);

      const expectedAlwaysFail = alwaysFailReferenceAddress(0);
      const lockedUtxos = await provider.fetchAddressUTxOs(expectedAlwaysFail);
      for (const key of GLOBAL_SCRIPT_KEYS) {
        const ref = deployment.referenceScripts[key]!;
        const found = lockedUtxos.find(
          (u) => u.input.txHash === ref.txHash && u.input.outputIndex === ref.outputIndex,
        );
        expect(found).toBeDefined();
      }

      // 2. Simulate preprod's spendable reference-script UTxO sitting at the deploy
      //    wallet's own address with a large ADA balance, then verify createEvent
      //    never spends it via coin selection.
      const scripts = resolveScripts(bundledBlueprint, deployment);
      const builder = new TxBuilder({ network, provider });
      const publishAtWallet = await builder.build(
        [
          output({
            address,
            value: { lovelace: 80_000_000n },
            scriptRef: { code: scripts.event.code, version: LANGUAGE_VERSION },
            label: "walletRef",
          }),
        ],
        { payer: wallet },
      );
      await publishAtWallet.sign();
      await publishAtWallet.submit();
      await waitForTx(provider, publishAtWallet.txHash, address);

      const walletBefore = await provider.fetchAddressUTxOs(address);
      const walletRefUtxo = walletBefore.find(
        (u) => u.input.txHash === publishAtWallet.txHash && Boolean(u.output.scriptRef || u.output.scriptHash),
      );
      expect(walletRefUtxo).toBeDefined();

      const client = createCarrotClient({
        provider,
        wallet,
        network,
        deployment,
      });
      const now = await chainTime(provider);
      const eventInput: CreateEventInput = {
        organizer: pkh,
        currency: ADA_CURRENCY,
        ticketPrice: 5_000_000n,
        maxResaleSurcharge: 2_000,
        resaleFee: 500,
        maxTickets: 2,
        lotCount: 1,
        vouchersPerTicket: 0,
        vouchers: [],
        staff: [],
        eventDate: now + 3_600_000,
        distributionDate: now + 7_200_000,
      };
      const plan = await client.createEvent(eventInput);
      const signed = await wallet.signTx(plan.unsignedTxHex, false);
      const createHash = await client.submit(signed);
      await waitForTx(provider, createHash, address);

      // The large 80 ADA reference-script UTxO at the wallet address MUST remain unspent.
      const walletAfter = await provider.fetchAddressUTxOs(address);
      const stillPresent = walletAfter.find(
        (u) =>
          u.input.txHash === walletRefUtxo!.input.txHash &&
          u.input.outputIndex === walletRefUtxo!.input.outputIndex,
      );
      expect(stillPresent).toBeDefined();
    },
    240_000,
  );
});
