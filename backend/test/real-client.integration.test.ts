// L3 ↔ L4 live devnet integration test:
// Boots the real NestJS API + PGlite + createRealClient (read-only, no wallet)
// against a live Yaci Cardano devnet with real Aiken Plutus V3 validators,
// creates an event with typed vouchers ["DRINK", "DRINK", "MERCH"], buys all 3
// tickets on-chain, and verifies real HTTP endpoints (events, staff, tickets,
// CIP-8 check-ins, and typed voucher redemption validation).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { deserializeAddress, MeshWallet } from "@meshsdk/core";
import request from "supertest";
import { describe, expect, it } from "vitest";
import {
  buildBuyTicketTx,
  buildCreateEventTx,
  bundledBlueprint,
  type CarrotDeployment,
  chainTime,
  createTicketQr,
  hasBundledBlueprint,
  launchPlatform,
  resolveScripts,
} from "zanahoria-off-chain";
import {
  createWalletFromEnv,
  resolveNetwork,
  saveCarrotDeployment,
  topupOnDevnet,
  waitForTx,
} from "zanahoria-off-chain/node";
import {
  ADA_CURRENCY,
  api,
  type CreateEventInput,
  type DataSigner,
  type PlatformConfig,
} from "zanahoria-shared";

import { createApp } from "../src/app.js";
import { createRealClient, realClientOptions } from "../src/chain/real-client.js";
import { loadConfig } from "../src/config.js";
import { migrateUp, openDb } from "../src/db/db.js";

const INDEXER_URL = (process.env.INDEXER_URL ?? "").trim();
const YACI_ADMIN_URL = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();
const canRun = INDEXER_URL.length > 0 && hasBundledBlueprint();

describe.runIf(canRun)("L4 backend ↔ L3 real CarrotClient devnet integration", () => {
  it(
    "serves live on-chain events, typed-voucher tickets, CIP-8 check-ins, and typed redemption checks",
    async () => {
      const makeWallet = async () => {
        const mnemonic = MeshWallet.brew() as string[];
        // Create wallet + paired provider via zanahoria-off-chain/node so both
        // share the same @meshsdk/core instance and UTxO cache invalidation.
        const { wallet, provider } = await createWalletFromEnv({
          network: "preview",
          networkId: 0,
          provider: { kind: "yaci", url: INDEXER_URL, adminUrl: YACI_ADMIN_URL },
          mnemonic,
        });
        const address = await wallet.getChangeAddress();
        const pkh = deserializeAddress(address).pubKeyHash;
        const signer: DataSigner = {
          signData: (payloadHex) => wallet.signData(payloadHex, address),
        };
        return { mnemonic, wallet, provider, address, pkh, signer };
      };

      const org = await makeWallet();
      const buyer = await makeWallet();
      const staff = await makeWallet();
      const provider = org.provider;

      await topupOnDevnet(org.provider, org.address, "10000");
      await topupOnDevnet(org.provider, org.address, "50");
      await topupOnDevnet(buyer.provider, buyer.address, "5000");
      await topupOnDevnet(buyer.provider, buyer.address, "50");

      const network = await resolveNetwork(
        {
          network: "preview",
          networkId: 0,
          provider: { kind: "yaci", url: INDEXER_URL, adminUrl: YACI_ADMIN_URL },
          mnemonic: org.mnemonic,
        },
        provider,
      );

      // 1. Launch PlatformSettings on-chain and persist carrot.deployment.json
      const initialConfig: PlatformConfig = {
        platformPkh: org.pkh,
        feeBp: 250,
        feeFixed: 500_000n,
        resaleFeeBp: 100,
        paused: false,
      };
      const launched = await launchPlatform({
        provider,
        wallet: org.wallet,
        network,
        config: initialConfig,
        applyDelay: 5_000,
      });
      await launched.built.sign();
      await launched.built.submit();
      await waitForTx(provider, launched.built.txHash, org.address);

      const deployment: CarrotDeployment = {
        network: "preview",
        networkId: 0,
        settings: launched.deployment,
        referenceScripts: {},
        escrowStakeRegistered: false,
      };

      const tmpDir = mkdtempSync(join(tmpdir(), "carrot-l4-devnet-"));
      const deploymentPath = join(tmpDir, "carrot.deployment.json");
      saveCarrotDeployment(deployment, deploymentPath);

      const handle = await openDb({ databaseUrl: null });
      let app: Awaited<ReturnType<typeof createApp>> | undefined;

      try {
        await migrateUp(handle.db);

        // 2. Instantiate the REAL read-only CarrotClient through backend's L4.12 seam
        const realClient = await createRealClient(
          realClientOptions(
            {
              INDEXER_URL,
              CARROT_DEPLOYMENT_FILE: deploymentPath,
            },
            "preview",
          ),
        );

        expect(await realClient.getPlatformConfig()).toEqual(initialConfig);

        // Boot the real NestJS API backed by realClient (dev-login enabled only for test auth cookies)
        const config = {
          ...loadConfig({ NODE_ENV: "test", CARDANO_NETWORK: "preview" }),
          chain: "mock" as const,
        };
        app = await createApp(
          {
            config,
            db: handle.db,
            clock: () => Date.now(),
            client: realClient,
          },
          { logger: false },
        );
        const server = app.getHttpServer();
        const as = async (pkh: string) => {
          const agent = request.agent(server);
          await agent.post("/auth/dev-login").send({ pkh }).expect(200);
          return agent;
        };

        // 3. Create event on-chain with typed vouchers ["DRINK", "DRINK", "MERCH"]
        const scripts = resolveScripts(bundledBlueprint, deployment);
        const DRINK = api.encodeVoucherCode("DRINK");
        const MERCH = api.encodeVoucherCode("MERCH");
        const chainNow = await chainTime(provider);

        const eventInput: CreateEventInput = {
          organizer: org.pkh,
          currency: ADA_CURRENCY,
          ticketPrice: 5_000_000n,
          maxResaleSurcharge: 2_000,
          resaleFee: 500,
          maxTickets: 3,
          lotCount: 3,
          vouchersPerTicket: 1,
          vouchers: [DRINK, DRINK, MERCH],
          staff: [{ pkh: staff.pkh, payment: { kind: "Percentage", bp: 1_000 } }],
          eventDate: chainNow + 3_600_000,
          distributionDate: chainNow + 7_200_000,
        };
        const created = await buildCreateEventTx({
          provider,
          wallet: org.wallet,
          network,
          scripts,
          eventInput,
        });
        await created.built.sign();
        await created.built.submit();
        await waitForTx(provider, created.built.txHash, org.address);

        const policy = created.eventPolicy;

        // Register event metadata in NestJS backend: stranger rejected (403), organizer succeeds (201)
        const buyerAgent = await as(buyer.pkh);
        await buyerAgent
          .post("/events")
          .send({ eventPolicy: policy, name: "Hijack" })
          .expect(403);

        const orgAgent = await as(org.pkh);
        await orgAgent
          .post("/events")
          .send({
            eventPolicy: policy,
            name: "Devnet Live Party",
            location: "Cardano Devnet",
          })
          .expect(201);

        // 4. Buyer buys all 3 tickets on-chain
        for (let i = 0; i < 3; i++) {
          const buy = await buildBuyTicketTx({
            provider: buyer.provider,
            wallet: buyer.wallet,
            network,
            scripts,
            eventPolicy: policy,
            buyer: { pkh: buyer.pkh, address: buyer.address },
            platformAddress: org.address,
          });
          await buy.built.sign();
          await buy.built.submit();
          await waitForTx(buyer.provider, buy.built.txHash, buyer.address);
        }

        // 5. Verify NestJS API reads live on-chain event, staff view, and typed tickets
        const evRes = await request(server).get(`/events/${policy}`).expect(200);
        expect(evRes.body).toMatchObject({
          eventPolicy: policy,
          name: "Devnet Live Party",
          onChain: true,
          status: "OnSale",
          soldCount: 3,
          vouchersPerTicket: 1,
          vouchers: [DRINK, DRINK, MERCH],
        });

        const staffAgent = await as(staff.pkh);
        const staffMe = await staffAgent.get(`/events/${policy}/staff/me`).expect(200);
        expect(staffMe.body).toMatchObject({
          soldCount: 3,
          expectedShare: "1500000", // 10% of 3 × 5 ADA
        });

        const myTickets = await buyerAgent.get("/me/tickets").expect(200);
        const current = (myTickets.body.current as api.TicketDto[])
          .filter((t) => t.eventPolicy === policy)
          .sort((a, b) => a.number - b.number);
        expect(current).toHaveLength(3);
        expect(current[0]!.voucherTypes).toEqual([{ code: DRINK, amount: 1 }]);
        expect(current[1]!.voucherTypes).toEqual([{ code: DRINK, amount: 1 }]);
        expect(current[2]!.voucherTypes).toEqual([{ code: MERCH, amount: 1 }]);

        // 6. Real CIP-8 signed QR check-in against live on-chain owner
        const qr1 = await createTicketQr(buyer.signer, policy, 1);
        const checkIn = await staffAgent
          .post(`/events/${policy}/check-ins`)
          .send({ qr: qr1 })
          .expect(201);
        expect(checkIn.body.ticketNumber).toBe(1);

        // Anti-replay: second scan of ticket #1 is rejected (409)
        await staffAgent
          .post(`/events/${policy}/check-ins`)
          .send({ qr: qr1 })
          .expect(409);

        // 7. Real typed-voucher redemption scan against live on-chain UTxO
        // Ticket #1 holds DRINK, NOT MERCH -> 422 controlled rejection
        const badScan = await staffAgent
          .post(`/events/${policy}/redemptions/scan`)
          .send({ code: api.redeemCode(1, qr1, MERCH) })
          .expect(422);
        expect(badScan.body.message).toMatch(/only 0 MERCH/i);

        // Ticket #1 holds DRINK -> 201 awaiting_owner with voucherCode = DRINK
        const goodScan = await staffAgent
          .post(`/events/${policy}/redemptions/scan`)
          .send({ code: api.redeemCode(1, qr1, DRINK) })
          .expect(201);
        expect(goodScan.body).toMatchObject({
          status: "awaiting_owner",
          ticketNumber: 1,
          amount: 1,
          voucherCode: DRINK,
          ownerPkh: buyer.pkh,
          staffPkh: staff.pkh,
        });

        const openForTicket = await buyerAgent
          .get(`/events/${policy}/tickets/1/redemptions`)
          .expect(200);
        expect(openForTicket.body).toHaveLength(1);
        expect(openForTicket.body[0].voucherCode).toBe(DRINK);
      } finally {
        await app?.close();
        await handle.close();
        rmSync(tmpDir, { recursive: true, force: true });
      }
    },
    240_000,
  );
});
