import { deserializeAddress, MeshWallet } from "@meshsdk/core";
import { describe, expect, it } from "vitest";
import { ADA_CURRENCY, type CreateEventInput } from "zanahoria-shared/domain";

import {
  createProvider,
  resolveNetwork,
  topupOnDevnet,
  waitForTx,
} from "../../node.js";
import { chainTime } from "../../settings.js";
import { bundledBlueprint, hasBundledBlueprint } from "../blueprint.js";
import { getEvent } from "../queries.js";
import { resolveScripts } from "../scripts.js";
import { buildCreateEventTx } from "./createEvent.js";

const INDEXER_URL = (process.env.INDEXER_URL ?? "").trim();
const YACI_ADMIN_URL = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();
const canRun = INDEXER_URL.length > 0 && hasBundledBlueprint();

describe.runIf(canRun)("createEvent devnet integration (L3.7)", () => {
  it(
    "creates an event with K lots covering 1..max and rejects adulterated txs",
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
      await topupOnDevnet(provider, address, "50"); // second UTxO for collateral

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

      const scripts = resolveScripts(bundledBlueprint, {
        networkId: 0,
        settings: {
          seedUtxo: { txHash: "00".repeat(32), outputIndex: 0 },
          authKeyHash: pubKeyHash,
          applyDelay: 0,
        },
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

      const now = await chainTime(provider);
      const baseInput: CreateEventInput = {
        organizer: pubKeyHash,
        currency: ADA_CURRENCY,
        ticketPrice: 10_000_000n,
        maxResaleSurcharge: 2_000,
        resaleFee: 500,
        maxTickets: 10,
        lotCount: 3,
        vouchersPerTicket: 1,
        staff: [],
        eventDate: now + 3_600_000,
        distributionDate: now + 7_200_000,
      };

      // Happy path
      const created = await buildCreateEventTx({
        provider,
        wallet,
        network,
        scripts,
        eventInput: baseInput,
      });
      expect(created.txBytes).toBeLessThan(15_360);
      await created.built.sign();
      await created.built.submit();
      await waitForTx(provider, created.built.txHash, address);

      const ev = await getEvent(
        provider,
        {
          eventAddress: scripts.event.address,
          lotAddress: scripts.lot.address,
          ticketsAddress: scripts.tickets.address,
        },
        created.eventPolicy,
      );
      expect(ev).not.toBeNull();
      expect(ev!.soldCount).toBe(0);
      expect(ev!.lots).toHaveLength(3);

      // Adulterated tx #1: price < 2 ADA (skipping Zod) must be rejected by validator
      await expect(
        buildCreateEventTx({
          provider,
          wallet,
          network,
          scripts,
          eventInput: { ...baseInput, ticketPrice: 1_000_000n },
          skipValidation: true,
        }),
      ).rejects.toThrow();

      // Adulterated tx #2: lot ranges with a gap must be rejected by validator
      await expect(
        buildCreateEventTx({
          provider,
          wallet,
          network,
          scripts,
          eventInput: baseInput,
          skipValidation: true,
          overrideLotRanges: [
            { first: 1, last: 3 },
            { first: 5, last: 7 }, // gap at 4!
            { first: 8, last: 10 },
          ],
        }),
      ).rejects.toThrow();
    },
    180_000,
  );
});
