import {
  type BuiltTx,
  type NetworkInput,
  pubKeyAddress,
  serializeAddressObj,
  TxBuilder,
  type TxWallet,
  type UTxO,
} from "@meshsdk/core";
import {
  type BuyQuote,
  type CarrotClient,
  type CreateEventInput,
  type DataSigner,
  EVENT_TOKEN_NAME,
  EventNotFoundError,
  type EventView,
  type Lovelace,
  type Party,
  type PlatformConfig,
  type PolicyId,
  type QrCheck,
  type ResaleQuote,
  type StaffView,
  TicketNotFoundError,
  type TicketView,
  type TxPlan,
  ValidationError,
  type VerificationKeyHash,
} from "zanahoria-shared/domain";

import { chainTime } from "../settings.js";
import {
  type Blueprint,
  bundledBlueprint,
  type ChainProvider,
} from "./blueprint.js";
import {
  decodeEscrowDatum,
  decodeEventDatum,
  decodeTicketDatum,
} from "./codec.js";
import type { CarrotDeployment, OutRef } from "./deployment.js";
import { referenceTokenName, userTokenName } from "./formulas.js";
import { CarrotPlatform } from "./platform.js";
import { createTicketQr, verifyTicketQr } from "./qr.js";
import {
  getEvent,
  getListedTickets,
  getStaffView,
  getTicket,
  getTicketsByOwner,
  listEvents,
  type QueryAddresses,
} from "./queries.js";
import { calculateBuyQuote, calculateResaleQuote } from "./quote.js";
import { resolveScripts } from "./scripts.js";
import { buildBuyTicketTx } from "./tx/buyTicket.js";
import { buildCreateEventTx } from "./tx/createEvent.js";
import {
  buildCancelEventTx,
  buildCloseLotsTx,
  buildDistributeTx,
  buildMarkAbsentTx,
  buildUpdateVouchersTx,
} from "./tx/eventAdmin.js";
import { buildReleaseNextBatchTx } from "./tx/release.js";
import {
  buildBuyResaleTx,
  buildListTicketTx,
  buildUnlistTicketTx,
} from "./tx/resale.js";
import {
  buildBurnTicketParts,
  buildClaimRefundParts,
  buildRedeemParts,
  buildWithdrawTicketParts,
} from "./tx/tickets.js";
import { protectReferenceScriptsWallet } from "./tx/payer.js";

export type CreateCarrotClientOptions = {
  provider: ChainProvider;
  /** Optional for read-only callers (e.g. backend API); required to build txs. */
  wallet?: TxWallet;
  network: NetworkInput;
  deployment: CarrotDeployment;
  /** Defaults to the build-time bundled blueprint (`BlueprintMissingError` if absent). */
  blueprint?: Blueprint | null;
  /** Optional PKH -> base address resolver (D-12). Falls back to enterprise address. */
  resolveAddress?: (pkh: VerificationKeyHash) => Promise<string> | string;
};

function toTxPlan(
  built: BuiltTx,
  summary: string,
  requiredSigners: VerificationKeyHash[],
): TxPlan {
  return {
    unsignedTxHex: built.tx,
    txBodyHash: built.txHash,
    summary,
    requiredSigners,
  };
}

/**
 * Construct the real on-chain `CarrotClient` backed by MeshJS, `@contracts-library/meshjs`
 * Settings, and the compiled Carrot blueprint (L3.14 / M4).
 */
export function createCarrotClient(
  options: CreateCarrotClientOptions,
): CarrotClient {
  const { provider, network, deployment } = options;
  const protectedRefs: OutRef[] = Object.values(
    deployment.referenceScripts,
  ).filter((r): r is OutRef => r !== undefined);
  const wallet = options.wallet
    ? protectReferenceScriptsWallet(options.wallet, protectedRefs)
    : undefined;
  const blueprint =
    options.blueprint !== undefined ? options.blueprint : bundledBlueprint;
  const scripts = resolveScripts(blueprint, deployment);

  const addresses: QueryAddresses = {
    eventAddress: scripts.event.address,
    lotAddress: scripts.lot.address,
    ticketsAddress: scripts.tickets.address,
    ticketReferenceAddress: scripts.ticketReference.address,
  };

  const platform = new CarrotPlatform({
    provider,
    wallet,
    network,
    deployment: deployment.settings,
  });

  const requireWallet = (): TxWallet => {
    if (!wallet) {
      throw new ValidationError(
        "A signing wallet is required to build transactions; this CarrotClient was created in read-only mode.",
      );
    }
    return wallet;
  };

  const addressFor = async (pkh: VerificationKeyHash): Promise<string> => {
    if (options.resolveAddress) return options.resolveAddress(pkh);
    return serializeAddressObj(pubKeyAddress(pkh), scripts.networkId);
  };

  async function fetchEventUtxo(eventPolicy: PolicyId): Promise<UTxO> {
    const utxos = await provider.fetchAddressUTxOs(
      scripts.event.address,
      eventPolicy + EVENT_TOKEN_NAME,
    );
    const u = utxos.find((x) => x.output.plutusData !== undefined);
    if (!u) throw new EventNotFoundError(eventPolicy);
    return u;
  }

  async function fetchTicketUtxo(
    eventPolicy: PolicyId,
    number: number,
  ): Promise<UTxO> {
    const utxos = await provider.fetchAddressUTxOs(
      scripts.tickets.address,
      eventPolicy + userTokenName(number),
    );
    const u = utxos.find((x) => x.output.plutusData !== undefined);
    if (!u) throw new TicketNotFoundError(eventPolicy, number);
    return u;
  }

  return {
    // Queries
    getPlatformConfig(): Promise<PlatformConfig> {
      return platform.getPlatformConfig();
    },

    listEvents(): Promise<EventView[]> {
      return listEvents(provider, addresses);
    },

    getEvent(eventPolicy: PolicyId): Promise<EventView | null> {
      return getEvent(provider, addresses, eventPolicy);
    },

    getStaffView(
      eventPolicy: PolicyId,
      pkh: VerificationKeyHash,
    ): Promise<StaffView | null> {
      return getStaffView(provider, addresses, eventPolicy, pkh);
    },

    getTicketsByOwner(pkh: VerificationKeyHash): Promise<TicketView[]> {
      return getTicketsByOwner(provider, addresses, pkh);
    },

    getTicket(
      eventPolicy: PolicyId,
      number: number,
    ): Promise<TicketView | null> {
      return getTicket(provider, addresses, eventPolicy, number);
    },

    getListedTickets(eventPolicy?: PolicyId): Promise<TicketView[]> {
      return getListedTickets(provider, addresses, eventPolicy);
    },

    async quoteBuy(eventPolicy: PolicyId): Promise<BuyQuote> {
      const [ev, config] = await Promise.all([
        getEvent(provider, addresses, eventPolicy),
        platform.getPlatformConfig(),
      ]);
      if (!ev) throw new EventNotFoundError(eventPolicy);
      const platformAddress = await addressFor(config.platformPkh);
      return calculateBuyQuote({
        event: ev,
        config,
        ticketsAddress: scripts.tickets.address,
        referenceAddress: scripts.ticketReference.address,
        platformAddress,
      });
    },

    async quoteResale(
      eventPolicy: PolicyId,
      number: number,
    ): Promise<ResaleQuote> {
      const [ticket, config] = await Promise.all([
        getTicket(provider, addresses, eventPolicy, number),
        platform.getPlatformConfig(),
      ]);
      if (!ticket) throw new TicketNotFoundError(eventPolicy, number);
      const [sellerAddress, organizerAddress, platformAddress] =
        await Promise.all([
          addressFor(ticket.owner),
          addressFor(ticket.organizer),
          addressFor(config.platformPkh),
        ]);
      return calculateResaleQuote({
        ticket,
        config,
        sellerAddress,
        organizerAddress,
        platformAddress,
      });
    },

    // Transactions
    async createEvent(
      input: CreateEventInput,
    ): Promise<TxPlan & { eventPolicy: PolicyId }> {
      const res = await buildCreateEventTx({
        provider,
        wallet: requireWallet(),
        network,
        scripts,
        eventInput: input,
      });
      return {
        ...toTxPlan(res.built, `CreateEvent ${res.eventPolicy}`, [
          input.organizer,
        ]),
        eventPolicy: res.eventPolicy,
      };
    },

    async buyTicket(
      eventPolicy: PolicyId,
      buyer: Party,
    ): Promise<TxPlan & { number: number }> {
      const config = await platform.getPlatformConfig();
      const platformAddress = await addressFor(config.platformPkh);
      const res = await buildBuyTicketTx({
        provider,
        wallet: requireWallet(),
        network,
        scripts,
        eventPolicy,
        buyer,
        platformAddress,
        lotReferenceScript: deployment.referenceScripts.lot,
      });
      return {
        ...toTxPlan(res.built, `Buy ticket #${res.number} (${eventPolicy})`, []),
        number: res.number,
      };
    },

    async markAbsent(
      eventPolicy: PolicyId,
      staffPkh: VerificationKeyHash,
    ): Promise<TxPlan> {
      const ev = await getEvent(provider, addresses, eventPolicy);
      if (!ev) throw new EventNotFoundError(eventPolicy);
      const built = await buildMarkAbsentTx({
        provider,
        wallet: requireWallet(),
        network,
        scripts,
        eventPolicy,
        staffPkh,
        eventReferenceScript: deployment.referenceScripts.event,
      });
      return toTxPlan(built, `MarkAbsent ${staffPkh} (${eventPolicy})`, [
        ev.organizer,
      ]);
    },

    async updateVouchers(
      eventPolicy: PolicyId,
      vouchers: string[],
      amount: number,
    ): Promise<TxPlan> {
      const ev = await getEvent(provider, addresses, eventPolicy);
      if (!ev) throw new EventNotFoundError(eventPolicy);
      const built = await buildUpdateVouchersTx({
        provider,
        wallet: requireWallet(),
        network,
        scripts,
        eventPolicy,
        vouchers,
        amount,
        eventReferenceScript: deployment.referenceScripts.event,
      });
      return toTxPlan(
        built,
        `UpdateVouchers (${amount}, ${vouchers.length} code(s)) (${eventPolicy})`,
        [ev.organizer],
      );
    },

    async cancelEvent(eventPolicy: PolicyId): Promise<TxPlan> {
      const ev = await getEvent(provider, addresses, eventPolicy);
      if (!ev) throw new EventNotFoundError(eventPolicy);
      const built = await buildCancelEventTx({
        provider,
        wallet: requireWallet(),
        network,
        scripts,
        eventPolicy,
        eventReferenceScript: deployment.referenceScripts.event,
      });
      return toTxPlan(built, `Cancel ${eventPolicy}`, [ev.organizer]);
    },

    async distribute(eventPolicy: PolicyId): Promise<TxPlan> {
      const built = await buildDistributeTx({
        provider,
        wallet: requireWallet(),
        network,
        scripts,
        eventPolicy,
        eventReferenceScript: deployment.referenceScripts.event,
      });
      return toTxPlan(built, `Distribute ${eventPolicy}`, []);
    },

    async releaseNextBatch(eventPolicy: PolicyId): Promise<TxPlan | null> {
      const escrowRef = deployment.referenceScripts.escrow;
      const [escrowReferenceUtxo] = escrowRef
        ? await provider.fetchUTxOs(escrowRef.txHash, escrowRef.outputIndex)
        : [];
      const res = await buildReleaseNextBatchTx({
        provider,
        wallet: requireWallet(),
        network,
        scripts,
        eventPolicy,
        escrowStakeRegistered: deployment.escrowStakeRegistered,
        escrowReferenceUtxo,
        resolveAddress: addressFor,
      });
      if (!res) return null;
      return toTxPlan(
        res.built,
        `Release ${res.batch.utxos.length} escrow(s) (${eventPolicy})`,
        [],
      );
    },

    async closeLots(eventPolicy: PolicyId): Promise<TxPlan> {
      const ev = await getEvent(provider, addresses, eventPolicy);
      if (!ev) throw new EventNotFoundError(eventPolicy);
      const { built, closedCount, remainingCount } = await buildCloseLotsTx({
        provider,
        wallet: requireWallet(),
        network,
        scripts,
        eventPolicy,
        lotReferenceScript: deployment.referenceScripts.lot,
      });
      return toTxPlan(built, `CloseLots (${closedCount} closed, ${remainingCount} remaining) (${eventPolicy})`, [
        ev.organizer,
      ]);
    },

    async listTicket(
      eventPolicy: PolicyId,
      number: number,
      price: Lovelace,
    ): Promise<TxPlan> {
      const ticket = await getTicket(provider, addresses, eventPolicy, number);
      if (!ticket) throw new TicketNotFoundError(eventPolicy, number);
      const built = await buildListTicketTx({
        provider,
        wallet: requireWallet(),
        network,
        scripts,
        eventPolicy,
        number,
        price,
        ticketsReferenceScript: deployment.referenceScripts.tickets,
      });
      return toTxPlan(built, `List ticket #${number} for ${price}`, [
        ticket.owner,
      ]);
    },

    async unlistTicket(
      eventPolicy: PolicyId,
      number: number,
    ): Promise<TxPlan> {
      const ticket = await getTicket(provider, addresses, eventPolicy, number);
      if (!ticket) throw new TicketNotFoundError(eventPolicy, number);
      const built = await buildUnlistTicketTx({
        provider,
        wallet: requireWallet(),
        network,
        scripts,
        eventPolicy,
        number,
        ticketsReferenceScript: deployment.referenceScripts.tickets,
      });
      return toTxPlan(built, `Unlist ticket #${number}`, [ticket.owner]);
    },

    async buyResale(
      eventPolicy: PolicyId,
      number: number,
      buyer: Party,
    ): Promise<TxPlan> {
      const [ticket, config] = await Promise.all([
        getTicket(provider, addresses, eventPolicy, number),
        platform.getPlatformConfig(),
      ]);
      if (!ticket) throw new TicketNotFoundError(eventPolicy, number);
      const [sellerAddress, organizerAddress, platformAddress] =
        await Promise.all([
          addressFor(ticket.owner),
          addressFor(ticket.organizer),
          addressFor(config.platformPkh),
        ]);
      const { built } = await buildBuyResaleTx({
        provider,
        wallet: requireWallet(),
        network,
        scripts,
        eventPolicy,
        number,
        buyer,
        sellerAddress,
        organizerAddress,
        platformAddress,
        ticketsReferenceScript: deployment.referenceScripts.tickets,
      });
      return toTxPlan(built, `BuyResale ticket #${number}`, []);
    },

    async buildRedeem(
      eventPolicy: PolicyId,
      number: number,
      amount: number,
      staffPkh: VerificationKeyHash,
      code?: string,
    ): Promise<TxPlan> {
      const [eventUtxo, ticketUtxo, now] = await Promise.all([
        fetchEventUtxo(eventPolicy),
        fetchTicketUtxo(eventPolicy, number),
        chainTime(provider),
      ]);
      const event = decodeEventDatum(eventUtxo.output.plutusData!);
      const ticket = decodeTicketDatum(ticketUtxo.output.plutusData!);
      const { parts, requiredSigners } = buildRedeemParts({
        event,
        eventUtxo,
        ticket,
        ticketUtxo,
        code,
        amount,
        staffPkh,
        scripts,
        now,
        ticketsReferenceScript: deployment.referenceScripts.tickets,
      });
      const built = await new TxBuilder({ network, provider }).build(parts, {
        payer: requireWallet(),
      });
      return toTxPlan(
        built,
        `Redeem ${amount} voucher(s)${code ? ` (${code})` : ""} on ticket #${number}`,
        requiredSigners,
      );
    },

    async withdrawTicket(
      eventPolicy: PolicyId,
      number: number,
    ): Promise<TxPlan> {
      const [eventUtxo, ticketUtxo, now] = await Promise.all([
        fetchEventUtxo(eventPolicy),
        fetchTicketUtxo(eventPolicy, number),
        chainTime(provider),
      ]);
      const event = decodeEventDatum(eventUtxo.output.plutusData!);
      const ticket = decodeTicketDatum(ticketUtxo.output.plutusData!);
      const ownerAddress = await addressFor(ticket.owner);
      const { parts } = buildWithdrawTicketParts({
        ticket,
        ticketUtxo,
        ownerAddress,
        scripts,
        now,
        event,
        eventUtxo,
        ticketsReferenceScript: deployment.referenceScripts.tickets,
      });
      const built = await new TxBuilder({ network, provider }).build(parts, {
        payer: requireWallet(),
      });
      return toTxPlan(built, `Withdraw ticket #${number}`, [ticket.owner]);
    },

    async burnTicket(
      eventPolicy: PolicyId,
      number: number,
    ): Promise<TxPlan> {
      const [eventUtxo, refUtxos, escrowUtxos] = await Promise.all([
        fetchEventUtxo(eventPolicy),
        provider.fetchAddressUTxOs(
          scripts.ticketReference.address,
          eventPolicy + referenceTokenName(number),
        ),
        provider.fetchAddressUTxOs(scripts.escrow.address),
      ]);
      const event = decodeEventDatum(eventUtxo.output.plutusData!);
      const referenceUtxo = refUtxos[0];
      if (!referenceUtxo) throw new TicketNotFoundError(eventPolicy, number);

      const hasUnclaimedEscrow = escrowUtxos.some((u) => {
        if (!u.output.plutusData) return false;
        try {
          const d = decodeEscrowDatum(u.output.plutusData);
          return d.eventPolicy === eventPolicy && d.number === number;
        } catch {
          return false;
        }
      });

      const builder = new TxBuilder({ network, provider });
      const { changeAddress } = await builder.readPayer(requireWallet());
      const holderUtxos = await provider.fetchAddressUTxOs(
        changeAddress,
        eventPolicy + userTokenName(number),
      );
      const walletTicketUtxo = holderUtxos[0];
      if (!walletTicketUtxo) {
        throw new ValidationError(
          `Ticket #${number} (222) not found in wallet; withdraw it before burning.`,
        );
      }

      const { parts } = buildBurnTicketParts({
        eventPolicy,
        number,
        referenceUtxo,
        walletTicketUtxo,
        scripts,
        event,
        eventUtxo,
        hasUnclaimedEscrow,
        referenceScriptRef: deployment.referenceScripts.ticketReference,
      });
      const built = await builder.build(parts, { payer: requireWallet() });
      return toTxPlan(built, `Burn ticket #${number}`, []);
    },

    async claimRefund(
      eventPolicy: PolicyId,
      number: number,
    ): Promise<TxPlan> {
      const [eventUtxo, escrowUtxos] = await Promise.all([
        fetchEventUtxo(eventPolicy),
        provider.fetchAddressUTxOs(scripts.escrow.address),
      ]);
      const event = decodeEventDatum(eventUtxo.output.plutusData!);

      let matchedEscrow: { utxo: UTxO; datum: ReturnType<typeof decodeEscrowDatum> } | null = null;
      for (const u of escrowUtxos) {
        if (!u.output.plutusData) continue;
        try {
          const d = decodeEscrowDatum(u.output.plutusData);
          if (d.eventPolicy === eventPolicy && d.number === number) {
            matchedEscrow = { utxo: u, datum: d };
            break;
          }
        } catch {
          // ignore garbage
        }
      }
      if (!matchedEscrow) {
        throw new ValidationError(
          `No escrow UTxO found for ticket #${number} of event ${eventPolicy}.`,
        );
      }

      const builder = new TxBuilder({ network, provider });
      const { changeAddress } = await builder.readPayer(requireWallet());

      const lockedUtxos = await provider.fetchAddressUTxOs(
        scripts.tickets.address,
        eventPolicy + userTokenName(number),
      );
      const lockedUtxo = lockedUtxos.find((u) => u.output.plutusData !== undefined);
      const walletUtxos = lockedUtxo
        ? []
        : await provider.fetchAddressUTxOs(
            changeAddress,
            eventPolicy + userTokenName(number),
          );

      const { parts } = buildClaimRefundParts({
        event,
        eventUtxo,
        escrow: matchedEscrow.datum,
        escrowUtxo: matchedEscrow.utxo,
        holderAddress: changeAddress,
        scripts,
        ...(lockedUtxo
          ? {
              lockedTicket: {
                ticket: decodeTicketDatum(lockedUtxo.output.plutusData!),
                utxo: lockedUtxo,
              },
            }
          : { walletTicketUtxo: walletUtxos[0] }),
        escrowReferenceScript: deployment.referenceScripts.escrow,
        ticketsReferenceScript: deployment.referenceScripts.tickets,
      });
      const built = await builder.build(parts, { payer: requireWallet() });
      return toTxPlan(built, `ClaimRefund ticket #${number}`, []);
    },

    submit(signedTxHex: string): Promise<string> {
      return provider.submitTx(signedTxHex);
    },

    // QR
    createTicketQr(
      signer: DataSigner,
      eventPolicy: PolicyId,
      number: number,
    ): Promise<string> {
      return createTicketQr(signer, eventPolicy, number);
    },

    verifyTicketQr(
      payload: string,
      opts: { now: number; maxAgeMs: number; skewMs: number },
    ): Promise<QrCheck> {
      return verifyTicketQr(payload, {
        ...opts,
        networkId: scripts.networkId,
        resolveOwner: async (e, n) => {
          const t = await getTicket(provider, addresses, e, n);
          return t?.owner ?? null;
        },
      });
    },
  };
}
