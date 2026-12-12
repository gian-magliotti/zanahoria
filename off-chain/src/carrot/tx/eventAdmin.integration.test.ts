import {
  deserializeAddress,
  guard,
  MeshWallet,
  mint,
  output,
  referenceInput,
  spend,
  TxBuilder,
  validity,
} from "@meshsdk/core";
import { describe, expect, it } from "vitest";
import {
  ADA_CURRENCY,
  type CreateEventInput,
  EVENT_TOKEN_NAME,
  InvalidEventStateError,
  LOT_TOKEN_NAME,
  ValidationError,
} from "zanahoria-shared/domain";

import {
  createProvider,
  resolveNetwork,
  topupOnDevnet,
  waitForTx,
  waitUntil,
} from "../../node.js";
import { chainTime } from "../../settings.js";
import {
  bundledBlueprint,
  hasBundledBlueprint,
  LANGUAGE_VERSION,
} from "../blueprint.js";
import {
  decodeEventDatum,
  eventActionToData,
  eventDatumToData,
  lotActionToData,
  mintActionToData,
} from "../codec.js";
import { getEvent } from "../queries.js";
import { resolveScripts } from "../scripts.js";
import { buildCreateEventTx } from "./createEvent.js";
import {
  buildCancelEventTx,
  buildCloseLotsTx,
  buildDistributeTx,
  buildMarkAbsentTx,
  buildUpdateVouchersTx,
} from "./eventAdmin.js";

const INDEXER_URL = (process.env.INDEXER_URL ?? "").trim();
const YACI_ADMIN_URL = (
  process.env.YACI_ADMIN_URL ?? "http://localhost:10000"
).trim();
const canRun = INDEXER_URL.length > 0 && hasBundledBlueprint();

describe.runIf(canRun)("eventAdmin devnet integration (L3.9)", () => {
  it(
    "executes markAbsent, updateVouchers, closeLots (multi-lot), distribute (permissionless), cancelEvent, and rejects invalid transitions on-chain",
    async () => {
      const provider = createProvider({
        kind: "yaci",
        url: INDEXER_URL,
        adminUrl: YACI_ADMIN_URL,
      });

      const orgMnemonic = MeshWallet.brew() as string[];
      const organizerWallet = new MeshWallet({
        networkId: 0,
        fetcher: provider,
        submitter: provider,
        key: { type: "mnemonic", words: orgMnemonic },
      });
      await organizerWallet.init();
      const orgAddress = await organizerWallet.getChangeAddress();
      const { pubKeyHash: orgPkh } = deserializeAddress(orgAddress);

      // Second wallet to prove Distribute is permissionless (no organizer sig)
      const strangerMnemonic = MeshWallet.brew() as string[];
      const strangerWallet = new MeshWallet({
        networkId: 0,
        fetcher: provider,
        submitter: provider,
        key: { type: "mnemonic", words: strangerMnemonic },
      });
      await strangerWallet.init();
      const strangerAddress = await strangerWallet.getChangeAddress();

      await topupOnDevnet(provider, orgAddress, "10000");
      await topupOnDevnet(provider, orgAddress, "50"); // collateral UTxO
      await topupOnDevnet(provider, strangerAddress, "200");
      await topupOnDevnet(provider, strangerAddress, "50"); // collateral UTxO

      const network = await resolveNetwork(
        {
          network: "preview",
          networkId: 0,
          provider: {
            kind: "yaci",
            url: INDEXER_URL,
            adminUrl: YACI_ADMIN_URL,
          },
          mnemonic: orgMnemonic,
        },
        provider,
      );

      const scripts = resolveScripts(bundledBlueprint, {
        networkId: 0,
        settings: {
          seedUtxo: { txHash: "00".repeat(32), outputIndex: 0 },
          authKeyHash: orgPkh,
          applyDelay: 0,
        },
      });
      const queryAddrs = {
        eventAddress: scripts.event.address,
        lotAddress: scripts.lot.address,
        ticketsAddress: scripts.tickets.address,
      };

      const staff1Pkh = "aa".repeat(28);
      const staff2Pkh = "bb".repeat(28);
      const DRINK = Buffer.from("DRINK").toString("hex");
      const MERCH = Buffer.from("MERCH").toString("hex");

      // --- Event A: markAbsent, updateVouchers, negative checks, closeLots, distribute ---
      const now0 = await chainTime(provider);
      const eventADate = now0 + 25_000;
      const distADate = now0 + 38_000;

      const eventAInput: CreateEventInput = {
        organizer: orgPkh,
        currency: ADA_CURRENCY,
        ticketPrice: 5_000_000n,
        maxResaleSurcharge: 2_000,
        resaleFee: 500,
        maxTickets: 6,
        lotCount: 3,
        vouchersPerTicket: 1,
        vouchers: [DRINK],
        staff: [
          { pkh: staff1Pkh, payment: { kind: "Percentage", bp: 1_000 } },
          { pkh: staff2Pkh, payment: { kind: "Percentage", bp: 500 } },
        ],
        eventDate: eventADate,
        distributionDate: distADate,
      };

      const createdA = await buildCreateEventTx({
        provider,
        wallet: organizerWallet,
        network,
        scripts,
        eventInput: eventAInput,
      });
      await createdA.built.sign();
      await createdA.built.submit();
      await waitForTx(provider, createdA.built.txHash, orgAddress);

      const policyA = createdA.eventPolicy;
      const evA0 = await getEvent(provider, queryAddrs, policyA);
      expect(evA0?.lots).toHaveLength(3);
      expect(evA0?.status).toBe("OnSale");

      // Negative #1: closeLots before eventDate (OnSale, not sold out) -> off-chain + on-chain rejection
      await expect(
        buildCloseLotsTx({
          provider,
          wallet: organizerWallet,
          network,
          scripts,
          eventPolicy: policyA,
        }),
      ).rejects.toThrow(InvalidEventStateError);

      {
        const [evUtxos, lotUtxos] = await Promise.all([
          provider.fetchAddressUTxOs(
            scripts.event.address,
            policyA + EVENT_TOKEN_NAME,
          ),
          provider.fetchAddressUTxOs(
            scripts.lot.address,
            policyA + LOT_TOKEN_NAME,
          ),
        ]);
        const evUtxo = evUtxos[0]!;
        const lotUtxo = lotUtxos[0]!;
        const adulteratedClose = [
          spend.plutus({
            utxo: lotUtxo,
            script: { code: scripts.lot.code, version: LANGUAGE_VERSION },
            redeemer: { data: lotActionToData({ kind: "CloseLot" }) },
          }),
          referenceInput({ utxo: evUtxo }),
          mint.plutus({
            script: { reference: evUtxo, version: LANGUAGE_VERSION },
            policyId: policyA,
            redeemer: { data: mintActionToData({ kind: "BurnLot" }) },
            assets: { [LOT_TOKEN_NAME]: -1n },
          }),
          guard.pubKey({ keyHash: orgPkh }),
        ];
        await expect(
          new TxBuilder({ network, provider }).build(adulteratedClose, {
            payer: organizerWallet,
          }),
        ).rejects.toThrow();
      }

      // Negative #2: distribute before distributionDate -> off-chain + on-chain rejection
      await expect(
        buildDistributeTx({
          provider,
          wallet: organizerWallet,
          network,
          scripts,
          eventPolicy: policyA,
        }),
      ).rejects.toThrow(InvalidEventStateError);

      {
        const evUtxos = await provider.fetchAddressUTxOs(
          scripts.event.address,
          policyA + EVENT_TOKEN_NAME,
        );
        const evUtxo = evUtxos[0]!;
        const datum = decodeEventDatum(evUtxo.output.plutusData!);
        const lovelace = BigInt(
          evUtxo.output.amount.find((a) => a.unit === "lovelace")!.quantity,
        );
        const adulteratedDist = [
          spend.plutus({
            utxo: evUtxo,
            script: { code: scripts.event.code, version: LANGUAGE_VERSION },
            redeemer: { data: eventActionToData({ kind: "Distribute" }) },
          }),
          output({
            address: scripts.event.address,
            value: { lovelace, [policyA + EVENT_TOKEN_NAME]: 1n },
            datum: {
              type: "inline",
              data: eventDatumToData({ ...datum, status: "Distributing" }),
            },
            scriptRef: {
              code: evUtxo.output.scriptRef!.slice(4),
              version: LANGUAGE_VERSION,
            },
          }),
          validity({ from: now0 }),
        ];
        await expect(
          new TxBuilder({ network, provider }).build(adulteratedDist, {
            payer: organizerWallet,
          }),
        ).rejects.toThrow();
      }

      // Happy #1: markAbsent(staff1Pkh)
      const markTx = await buildMarkAbsentTx({
        provider,
        wallet: organizerWallet,
        network,
        scripts,
        eventPolicy: policyA,
        staffPkh: staff1Pkh,
      });
      await markTx.sign();
      await markTx.submit();
      await waitForTx(provider, markTx.txHash, orgAddress);

      const evAfterMark = await getEvent(provider, queryAddrs, policyA);
      expect(evAfterMark?.staff.find((s) => s.pkh === staff1Pkh)?.active).toBe(
        false,
      );
      expect(evAfterMark?.staff.find((s) => s.pkh === staff2Pkh)?.active).toBe(
        true,
      );

      // Controlled error: marking an already-absent staff member throws ValidationError
      await expect(
        buildMarkAbsentTx({
          provider,
          wallet: organizerWallet,
          network,
          scripts,
          eventPolicy: policyA,
          staffPkh: staff1Pkh,
        }),
      ).rejects.toThrow(ValidationError);

      // Controlled error: negative vouchers throws ValidationError
      await expect(
        buildUpdateVouchersTx({
          provider,
          wallet: organizerWallet,
          network,
          scripts,
          eventPolicy: policyA,
          amount: -1,
        }),
      ).rejects.toThrow(ValidationError);

      // Controlled error: empty vouchers with amount > 0 throws ValidationError
      await expect(
        buildUpdateVouchersTx({
          provider,
          wallet: organizerWallet,
          network,
          scripts,
          eventPolicy: policyA,
          vouchers: [],
          amount: 2,
        }),
      ).rejects.toThrow(ValidationError);

      // Happy #2: updateVouchers([DRINK, MERCH], 2)
      const vouchersTx = await buildUpdateVouchersTx({
        provider,
        wallet: organizerWallet,
        network,
        scripts,
        eventPolicy: policyA,
        vouchers: [DRINK, MERCH],
        amount: 2,
      });
      await vouchersTx.sign();
      await vouchersTx.submit();
      await waitForTx(provider, vouchersTx.txHash, orgAddress);

      const evAfterVouchers = await getEvent(provider, queryAddrs, policyA);
      expect(evAfterVouchers?.vouchersPerTicket).toBe(2);
      expect(evAfterVouchers?.vouchers).toEqual([DRINK, MERCH]);

      // Advance past eventDate
      await waitUntil(provider, eventADate + 2_000);

      // Negative #3: cancel after eventDate (D-6) -> off-chain + on-chain rejection
      await expect(
        buildCancelEventTx({
          provider,
          wallet: organizerWallet,
          network,
          scripts,
          eventPolicy: policyA,
        }),
      ).rejects.toThrow(InvalidEventStateError);

      {
        const evUtxos = await provider.fetchAddressUTxOs(
          scripts.event.address,
          policyA + EVENT_TOKEN_NAME,
        );
        const evUtxo = evUtxos[0]!;
        const datum = decodeEventDatum(evUtxo.output.plutusData!);
        const lovelace = BigInt(
          evUtxo.output.amount.find((a) => a.unit === "lovelace")!.quantity,
        );
        const adulteratedCancel = [
          spend.plutus({
            utxo: evUtxo,
            script: { code: scripts.event.code, version: LANGUAGE_VERSION },
            redeemer: { data: eventActionToData({ kind: "Cancel" }) },
          }),
          output({
            address: scripts.event.address,
            value: { lovelace, [policyA + EVENT_TOKEN_NAME]: 1n },
            datum: {
              type: "inline",
              data: eventDatumToData({ ...datum, status: "Cancelled" }),
            },
            scriptRef: {
              code: evUtxo.output.scriptRef!.slice(4),
              version: LANGUAGE_VERSION,
            },
          }),
          guard.pubKey({ keyHash: orgPkh }),
          validity({ until: eventADate + 15_000 }),
        ];
        await expect(
          new TxBuilder({ network, provider }).build(adulteratedCancel, {
            payer: organizerWallet,
          }),
        ).rejects.toThrow();
      }

      // Happy #3: closeLots after eventDate (closes all 3 lots in 1 tx, D-11)
      const closeA = await buildCloseLotsTx({
        provider,
        wallet: organizerWallet,
        network,
        scripts,
        eventPolicy: policyA,
      });
      expect(closeA.closedCount).toBe(3);
      await closeA.built.sign();
      await closeA.built.submit();
      await waitForTx(provider, closeA.built.txHash, orgAddress);

      const evAfterClose = await getEvent(provider, queryAddrs, policyA);
      expect(evAfterClose?.lots).toHaveLength(0);

      // Advance past distributionDate
      await waitUntil(provider, distADate + 2_000);

      // Happy #4: distribute (permissionless — submitted by strangerWallet!)
      const distTx = await buildDistributeTx({
        provider,
        wallet: strangerWallet,
        network,
        scripts,
        eventPolicy: policyA,
      });
      await distTx.sign();
      await distTx.submit();
      await waitForTx(provider, distTx.txHash, strangerAddress);

      const evAfterDist = await getEvent(provider, queryAddrs, policyA);
      expect(evAfterDist?.status).toBe("Distributing");

      // Controlled error (invariant 9): no event transition allowed once Distributing
      await expect(
        buildUpdateVouchersTx({
          provider,
          wallet: organizerWallet,
          network,
          scripts,
          eventPolicy: policyA,
          amount: 5,
        }),
      ).rejects.toThrow(InvalidEventStateError);
      await expect(
        buildDistributeTx({
          provider,
          wallet: organizerWallet,
          network,
          scripts,
          eventPolicy: policyA,
        }),
      ).rejects.toThrow(InvalidEventStateError);

      // --- Event B: cancelEvent before eventDate + closeLots while Cancelled ---
      const nowB = await chainTime(provider);
      const createdB = await buildCreateEventTx({
        provider,
        wallet: organizerWallet,
        network,
        scripts,
        eventInput: {
          ...eventAInput,
          lotCount: 2,
          maxTickets: 4,
          staff: [],
          eventDate: nowB + 120_000,
          distributionDate: nowB + 180_000,
        },
      });
      await createdB.built.sign();
      await createdB.built.submit();
      await waitForTx(provider, createdB.built.txHash, orgAddress);

      const policyB = createdB.eventPolicy;

      // Happy #5: cancelEvent before eventDate
      const cancelTx = await buildCancelEventTx({
        provider,
        wallet: organizerWallet,
        network,
        scripts,
        eventPolicy: policyB,
      });
      await cancelTx.sign();
      await cancelTx.submit();
      await waitForTx(provider, cancelTx.txHash, orgAddress);

      const evBCancelled = await getEvent(provider, queryAddrs, policyB);
      expect(evBCancelled?.status).toBe("Cancelled");

      // Happy #6: closeLots while Cancelled (even before eventDate)
      const closeB = await buildCloseLotsTx({
        provider,
        wallet: organizerWallet,
        network,
        scripts,
        eventPolicy: policyB,
      });
      expect(closeB.closedCount).toBe(2);
      await closeB.built.sign();
      await closeB.built.submit();
      await waitForTx(provider, closeB.built.txHash, orgAddress);

      const evBClosed = await getEvent(provider, queryAddrs, policyB);
      expect(evBClosed?.lots).toHaveLength(0);
    },
    240_000,
  );
});
