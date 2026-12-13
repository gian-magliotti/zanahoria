// @vitest-environment node
// L4.12 live devnet integration test:
// Exercises web/lib/chain.ts (`initRealBrowserClient`, `setBrowserWallet`,
// `applyWalletSignature`, and `/api/chain/deployment` discovery) end-to-end
// against a live Yaci Cardano devnet with real Aiken Plutus V3 validators:
//   launchPlatform -> createEvent (typed vouchers) -> buyTicket -> co-signed typed redeem.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type CarrotDeployment,
  chainTime,
  hasBundledBlueprint,
  launchPlatform,
} from "zanahoria-off-chain";
import {
  addressPubKeyHash,
  brewMnemonic,
  createWalletFromEnv,
  resolveNetwork,
  topupOnDevnet,
  waitForTx,
} from "zanahoria-off-chain/node";
import {
  ADA_CURRENCY,
  api,
  type CreateEventInput,
  type PlatformConfig,
} from "zanahoria-shared";
import {
  applyWalletSignature,
  initRealBrowserClient,
  resetRealClient,
  setBrowserWallet,
} from "@/lib/chain";

const INDEXER_URL = (process.env.INDEXER_URL ?? "").trim();
const YACI_ADMIN_URL = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();
const canRun = INDEXER_URL.length > 0 && hasBundledBlueprint();

afterEach(() => {
  resetRealClient();
  vi.restoreAllMocks();
});

describe.runIf(canRun)("L4.12 web real CarrotClient live devnet integration", () => {
  it(
    "discovers deployment, creates a typed-voucher event, buys a ticket, and co-signs a typed redeem on live devnet",
    async () => {
      const makeWallet = async () => {
        const mnemonic = brewMnemonic();
        const { wallet, provider } = await createWalletFromEnv({
          network: "preview",
          networkId: 0,
          provider: { kind: "yaci", url: INDEXER_URL, adminUrl: YACI_ADMIN_URL },
          mnemonic,
        });
        const address = await wallet.getChangeAddress();
        const pkh = addressPubKeyHash(address);
        return { mnemonic, wallet, provider, address, pkh };
      };

      const org = await makeWallet();
      const buyer = await makeWallet();
      const staff = await makeWallet();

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
        org.provider,
      );

      // 1. Launch PlatformSettings on live devnet
      const initialConfig: PlatformConfig = {
        platformPkh: org.pkh,
        feeBp: 250,
        feeFixed: 500_000n,
        resaleFeeBp: 100,
        paused: false,
      };
      const launched = await launchPlatform({
        provider: org.provider,
        wallet: org.wallet,
        network,
        config: initialConfig,
        applyDelay: 5_000,
      });
      await launched.built.sign();
      await launched.built.submit();
      await waitForTx(org.provider, launched.built.txHash, org.address);

      const deployment: CarrotDeployment = {
        network: "preview",
        networkId: 0,
        settings: launched.deployment,
        referenceScripts: {},
        escrowStakeRegistered: false,
      };

      // Intercept ONLY what our API answers (the deployment and where each person
      // gets paid: the address they signed in with) while forwarding all real Yaci
      // indexer requests to the live devnet.
      const realFetch = globalThis.fetch.bind(globalThis);
      vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if (url === "/api/chain/deployment") {
          return new Response(
            JSON.stringify({ network: "preview", deployment, indexerUrl: INDEXER_URL }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        const payee = /^\/api\/users\/([0-9a-f]{56})\/address$/.exec(url)?.[1];
        if (payee) {
          return Response.json({ address: [org, buyer, staff].find((w) => w.pkh === payee)?.address ?? null });
        }
        return realFetch(input, init);
      });

      // 2. Organizer initializes the real browser client via /api/chain/deployment
      setBrowserWallet(org.wallet);
      const orgClient = await initRealBrowserClient();
      expect(await orgClient.getPlatformConfig()).toEqual(initialConfig);

      const DRINK = api.encodeVoucherCode("DRINK");
      const MERCH = api.encodeVoucherCode("MERCH");
      const chainNow = await chainTime(org.provider);

      const eventInput: CreateEventInput = {
        organizer: org.pkh,
        currency: ADA_CURRENCY,
        ticketPrice: 5_000_000n,
        maxResaleSurcharge: 2_000,
        resaleFee: 500,
        maxTickets: 2,
        lotCount: 2,
        vouchersPerTicket: 2,
        vouchers: [DRINK, MERCH],
        staff: [{ pkh: staff.pkh, payment: { kind: "Percentage", bp: 1_000 } }],
        eventDate: chainNow + 3_600_000,
        distributionDate: chainNow + 7_200_000,
      };
      const createPlan = await orgClient.createEvent(eventInput);
      const createSig = await org.wallet.signTx(createPlan.unsignedTxHex, false);
      const createSigned = await applyWalletSignature(createPlan.unsignedTxHex, createSig);
      const createHash = await orgClient.submit(createSigned);
      await waitForTx(org.provider, createHash, org.address);

      const policy = createPlan.eventPolicy;
      const liveEvent = await orgClient.getEvent(policy);
      expect(liveEvent).toMatchObject({
        eventPolicy: policy,
        status: "OnSale",
        vouchersPerTicket: 2,
        vouchers: [DRINK, MERCH],
      });

      // 3. Buyer switches browser wallet and buys ticket #1 on live devnet
      setBrowserWallet(buyer.wallet);
      const buyerClient = await initRealBrowserClient();
      const buyPlan = await buyerClient.buyTicket(policy, {
        pkh: buyer.pkh,
        address: buyer.address,
      });
      const buySig = await buyer.wallet.signTx(buyPlan.unsignedTxHex, false);
      const buySigned = await applyWalletSignature(buyPlan.unsignedTxHex, buySig);
      const buyHash = await buyerClient.submit(buySigned);
      await waitForTx(buyer.provider, buyHash, buyer.address);

      const ticketNum = buyPlan.number;
      const bought = await buyerClient.getTicket(policy, ticketNum);
      expect(bought).not.toBeNull();
      expect(bought!.vouchersRemaining).toBe(2);
      expect(bought!.vouchers).toEqual([
        { code: DRINK, amount: 1 },
        { code: MERCH, amount: 1 },
      ]);

      // 4. Co-signed typed voucher redemption (redeem 1 DRINK, keep 1 MERCH)
      // Re-open buyer's MeshWallet with a fresh provider so its 10 s UTxO cache
      // doesn't serve the UTxO already spent by buyTicket (CIP-30 extensions track
      // spent UTxOs themselves; Node MeshWallet only clears its own provider cache).
      const freshBuyer = await createWalletFromEnv({
        network: "preview",
        networkId: 0,
        provider: { kind: "yaci", url: INDEXER_URL, adminUrl: YACI_ADMIN_URL },
        mnemonic: buyer.mnemonic,
      });
      setBrowserWallet(freshBuyer.wallet);
      const buyerRedeemClient = await initRealBrowserClient();
      const redeemPlan = await buyerRedeemClient.buildRedeem(policy, ticketNum, 1, staff.pkh, DRINK);
      const buyerPartial = await applyWalletSignature(
        redeemPlan.unsignedTxHex,
        await freshBuyer.wallet.signTx(redeemPlan.unsignedTxHex, true),
      );
      const bothSigned = await applyWalletSignature(
        buyerPartial,
        await staff.wallet.signTx(buyerPartial, true),
      );
      const redeemHash = await buyerRedeemClient.submit(bothSigned);
      await waitForTx(freshBuyer.provider, redeemHash, buyer.address);

      const afterRedeem = await buyerRedeemClient.getTicket(policy, ticketNum);
      expect(afterRedeem).not.toBeNull();
      expect(afterRedeem!.vouchersRemaining).toBe(1);
      expect(afterRedeem!.vouchers).toEqual([{ code: MERCH, amount: 1 }]);

      // Controlled rejection when trying to redeem DRINK again (0 remaining)
      await expect(
        buyerRedeemClient.buildRedeem(policy, ticketNum, 1, staff.pkh, DRINK),
      ).rejects.toThrow();
    },
    240_000,
  );
});
