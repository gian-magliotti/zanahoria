import { deserializeAddress, MeshWallet } from "@meshsdk/core";
import { describe, expect, it } from "vitest";
import {
  ADA_CURRENCY,
  type CreateEventInput,
  type PlatformConfig,
  PlatformPausedError,
  SoldOutError,
} from "zanahoria-shared/domain";

import {
  createProvider,
  resolveNetwork,
  topupOnDevnet,
  waitForTx,
  waitUntil,
} from "../../node.js";
import { chainTime } from "../../settings.js";
import { bundledBlueprint, hasBundledBlueprint } from "../blueprint.js";
import { CarrotPlatform, launchPlatform } from "../platform.js";
import { getEvent, getTicket, getTicketsByOwner } from "../queries.js";
import { resolveScripts } from "../scripts.js";
import { buildBuyTicketTx } from "./buyTicket.js";
import { buildCreateEventTx } from "./createEvent.js";
import { buildBuyResaleTx, buildListTicketTx } from "./resale.js";

const INDEXER_URL = (process.env.INDEXER_URL ?? "").trim();
const YACI_ADMIN_URL = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();
const canRun = INDEXER_URL.length > 0 && hasBundledBlueprint();

describe.runIf(canRun)("buyTicket devnet integration (L3.8 / M1)", () => {
  it(
    "launches platform, creates event (max=3, K=3), buys until SoldOutError, and blocks buys while paused",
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
      await topupOnDevnet(provider, address, "50");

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

      // 1. Launch Platform Settings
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
        applyDelay: 0,
      });
      await launched.built.sign();
      await launched.built.submit();
      await waitForTx(provider, launched.built.txHash, address);

      const scripts = resolveScripts(bundledBlueprint, {
        networkId: 0,
        settings: launched.deployment,
      });

      // The rest of this test never spends from escrow, ticket_reference or
      // event, so a wrong hash for them would go unnoticed: check them here.
      for (const [key, title] of [
        ["escrow", "escrow.escrow.spend"],
        ["ticketReference", "ticket_reference.ticket_reference.spend"],
        ["event", "event.event.spend"],
      ] as const) {
        const v = bundledBlueprint!.validators.find((x) => x.title === title);
        expect(scripts[key].hash).toBe(v?.hash);
      }
      const queryAddrs = {
        eventAddress: scripts.event.address,
        lotAddress: scripts.lot.address,
        ticketsAddress: scripts.tickets.address,
      };

      // 2. Create Event (maxTickets=3, lotCount=3) with typed vouchers round-robin (L2.12)
      const DRINK = Buffer.from("DRINK").toString("hex");
      const MERCH = Buffer.from("MERCH").toString("hex");
      const now = await chainTime(provider);
      const eventInput: CreateEventInput = {
        organizer: pubKeyHash,
        currency: ADA_CURRENCY,
        ticketPrice: 5_000_000n,
        maxResaleSurcharge: 2_000,
        resaleFee: 500,
        maxTickets: 3,
        lotCount: 3,
        vouchersPerTicket: 1,
        vouchers: [DRINK, DRINK, MERCH],
        staff: [],
        eventDate: now + 3_600_000,
        distributionDate: now + 7_200_000,
      };
      const created = await buildCreateEventTx({
        provider,
        wallet,
        network,
        scripts,
        eventInput,
      });
      await created.built.sign();
      await created.built.submit();
      await waitForTx(provider, created.built.txHash, address);

      // 3. Buy all 3 tickets
      const boughtNums: number[] = [];
      for (let i = 0; i < 3; i++) {
        const buy = await buildBuyTicketTx({
          provider,
          wallet,
          network,
          scripts,
          eventPolicy: created.eventPolicy,
          buyer: { pkh: pubKeyHash, address },
          platformAddress: address,
        });
        await buy.built.sign();
        await buy.built.submit();
        await waitForTx(provider, buy.built.txHash, address);
        boughtNums.push(buy.number);
      }

      expect(new Set(boughtNums)).toEqual(new Set([1, 2, 3]));
      const ev = await getEvent(provider, queryAddrs, created.eventPolicy);
      expect(ev?.soldCount).toBe(3);

      const owned = (await getTicketsByOwner(provider, queryAddrs, pubKeyHash))
        .filter((t) => t.eventPolicy === created.eventPolicy)
        .sort((a, b) => a.number - b.number);
      expect(owned).toHaveLength(3);
      // Round-robin ["DRINK", "DRINK", "MERCH"] with 1 voucher/ticket: #1 DRINK, #2 DRINK, #3 MERCH
      expect(owned[0]!.vouchers).toEqual([{ code: DRINK, amount: 1 }]);
      expect(owned[1]!.vouchers).toEqual([{ code: DRINK, amount: 1 }]);
      expect(owned[2]!.vouchers).toEqual([{ code: MERCH, amount: 1 }]);

      // 4. Fourth buy -> SoldOutError
      await expect(
        buildBuyTicketTx({
          provider,
          wallet,
          network,
          scripts,
          eventPolicy: created.eventPolicy,
          buyer: { pkh: pubKeyHash, address },
          platformAddress: address,
        }),
      ).rejects.toThrow(SoldOutError);

      // Resale of #3 spends its listed ticket and reads the live event reference.
      const resaleWallet = new MeshWallet({
        networkId: 0,
        fetcher: provider,
        submitter: provider,
        key: { type: "mnemonic", words: mnemonic },
        accountIndex: 1,
      });
      await resaleWallet.init();
      const resaleAddress = await resaleWallet.getChangeAddress();
      const resalePkh = deserializeAddress(resaleAddress).pubKeyHash;
      await topupOnDevnet(provider, resaleAddress, "50");
      await topupOnDevnet(provider, resaleAddress, "10");

      const listed = await buildListTicketTx({
        provider,
        wallet,
        network,
        scripts,
        eventPolicy: created.eventPolicy,
        number: 3,
        price: 5_000_000n,
      });
      await listed.sign();
      await listed.submit();
      await waitForTx(provider, listed.txHash, address);

      const { built: resale } = await buildBuyResaleTx({
        provider,
        wallet: resaleWallet,
        network,
        scripts,
        eventPolicy: created.eventPolicy,
        number: 3,
        buyer: { pkh: resalePkh },
        sellerAddress: address,
        organizerAddress: address,
        platformAddress: address,
      });
      await resale.sign();
      await resale.submit();
      await waitForTx(provider, resale.txHash, resaleAddress);
      expect(await getTicket(provider, queryAddrs, created.eventPolicy, 3)).toMatchObject({
        owner: resalePkh,
        listed: null,
        vouchers: [{ code: MERCH, amount: 1 }],
      });

      // 5. Pause platform -> PlatformPausedError
      const platform = new CarrotPlatform({
        provider,
        wallet,
        network,
        deployment: launched.deployment,
      });
      const prop = await platform.proposeConfig(
        { ...initialConfig, paused: true },
        undefined,
        15_000,
      );
      await prop.built.sign();
      await prop.built.submit();
      await waitForTx(provider, prop.built.txHash, address);
      await waitUntil(provider, prop.applyAfter);
      const app = await platform.applyConfig();
      await app.sign();
      await app.submit();
      await waitForTx(provider, app.txHash, address);

      await expect(
        buildBuyTicketTx({
          provider,
          wallet,
          network,
          scripts,
          eventPolicy: created.eventPolicy,
          buyer: { pkh: pubKeyHash, address },
          platformAddress: address,
        }),
      ).rejects.toThrow(PlatformPausedError);
    },
    240_000,
  );
});
