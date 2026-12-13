import {
  type BuiltTx,
  guard,
  type NetworkInput,
  output,
  referenceInput,
  spend,
  TxBuilder,
  type TxPart,
  type TxWallet,
  type UTxO,
  validity,
} from "@meshsdk/core";
import {
  EVENT_TOKEN_NAME,
  type EventDatum,
  EventNotFoundError,
  InvalidEventStateError,
  type Lovelace,
  type Party,
  type PlatformConfig,
  PlatformPausedError,
  type PolicyId,
  type ResaleQuote,
  ResalePriceExceedsCapError,
  type TicketDatum,
  TicketNotFoundError,
  TicketNotListedError,
  ValidationError,
} from "zanahoria-shared/domain";

import { chainTime } from "../../settings.js";
import {
  type ChainProvider,
  findSettingsUtxo,
  LANGUAGE_VERSION,
} from "../blueprint.js";
import { protectReferenceScriptsWallet } from "./payer.js";
import {
  decodeEventDatum,
  decodeTicketDatum,
  ticketActionToData,
  ticketDatumToData,
} from "../codec.js";
import type { OutRef } from "../deployment.js";
import { userTokenName } from "../formulas.js";
import { decodePlatformSettingsDatum } from "../platform.js";
import {
  calculateResaleQuote,
  estimateMinUtxo,
  feePaddingFor,
  type MinUtxoParams,
} from "../quote.js";
import type { ResolvedScripts } from "../scripts.js";
import { assertKeyAddress } from "./buyTicket.js";

const DEFAULT_TTL_MS = 300_000;

function utxoToValue(utxo: UTxO): Record<string, bigint> {
  const value: Record<string, bigint> = {};
  for (const a of utxo.output.amount) {
    value[a.unit] = (value[a.unit] ?? 0n) + BigInt(a.quantity);
  }
  return value;
}

function ticketsScriptSource(
  scripts: ResolvedScripts,
  ticketsReferenceScript?: OutRef,
) {
  return ticketsReferenceScript
    ? {
        reference: {
          txHash: ticketsReferenceScript.txHash,
          outputIndex: ticketsReferenceScript.outputIndex,
        },
        version: LANGUAGE_VERSION,
      }
    : { code: scripts.tickets.code, version: LANGUAGE_VERSION };
}

/** Build parts for `tickets.List` (spec §7.4). Re-listing at a new price is allowed. */
export function buildListTicketParts(input: {
  ticket: TicketDatum;
  ticketUtxo: UTxO;
  settingsUtxo: UTxO;
  config: PlatformConfig;
  price: Lovelace;
  scripts: ResolvedScripts;
  now: number;
  ticketsReferenceScript?: OutRef;
  protocolParams?: MinUtxoParams;
}): { parts: TxPart[]; nextTicketDatum: TicketDatum } {
  const { ticket, config, price, now } = input;
  if (config.paused) throw new PlatformPausedError();
  if (price < 0n) throw new ValidationError("Resale price must be >= 0.");
  if (price > ticket.maxPrice) {
    throw new ResalePriceExceedsCapError(price, ticket.maxPrice);
  }
  if (now >= ticket.resaleClose) {
    throw new InvalidEventStateError("Resale window has closed.");
  }

  const nextTicketDatum: TicketDatum = { ...ticket, listed: price };
  const validUntil = Math.min(ticket.resaleClose - 1_000, now + DEFAULT_TTL_MS);

  // `listed = Some(price)` makes the datum longer than `None`, so the
  // continuation can need more min-UTxO than the ticket holds (L2.11
  // preprod: 1 706 760 held, 1 732 620 needed). §7.4 lets lovelace grow, never
  // shrink: top it up to min-UTxO, paid by the owner's wallet.
  const value = utxoToValue(input.ticketUtxo);
  const continuation = (lovelace: bigint) =>
    output({
      address: input.scripts.tickets.address,
      value: { ...value, lovelace },
      datum: { type: "inline", data: ticketDatumToData(nextTicketDatum) },
      label: "ticketContinuation",
    });
  const held = value.lovelace ?? 0n;
  const min = estimateMinUtxo(continuation(held), input.protocolParams);

  const parts: TxPart[] = [
    spend.plutus({
      utxo: input.ticketUtxo,
      script: ticketsScriptSource(input.scripts, input.ticketsReferenceScript),
      redeemer: { data: ticketActionToData({ kind: "List", price }) },
      label: "ticket",
    }),
    referenceInput({ utxo: input.settingsUtxo, label: "settings" }),
    continuation(held >= min ? held : min),
    guard.pubKey({ keyHash: ticket.owner }),
    validity({ until: validUntil }),
  ];

  return { parts, nextTicketDatum };
}

/**
 * Build parts for `tickets.Unlist` (spec §7.4, Invariant 6: NEVER reads
 * Settings, so unlisting works even while the platform is paused).
 */
export function buildUnlistTicketParts(input: {
  ticket: TicketDatum;
  ticketUtxo: UTxO;
  scripts: ResolvedScripts;
  ticketsReferenceScript?: OutRef;
}): { parts: TxPart[]; nextTicketDatum: TicketDatum } {
  const { ticket } = input;
  if (ticket.listed === null) {
    throw new TicketNotListedError(ticket.eventPolicy, ticket.number);
  }

  const nextTicketDatum: TicketDatum = { ...ticket, listed: null };
  const parts: TxPart[] = [
    spend.plutus({
      utxo: input.ticketUtxo,
      script: ticketsScriptSource(input.scripts, input.ticketsReferenceScript),
      redeemer: { data: ticketActionToData({ kind: "Unlist" }) },
      label: "ticket",
    }),
    output({
      address: input.scripts.tickets.address,
      value: utxoToValue(input.ticketUtxo),
      datum: { type: "inline", data: ticketDatumToData(nextTicketDatum) },
      label: "ticketContinuation",
    }),
    guard.pubKey({ keyHash: ticket.owner }),
  ];

  return { parts, nextTicketDatum };
}

const BUYER_PKH_RE = /^[0-9a-f]{56}$/;

/**
 * Build parts for `tickets.BuyResale` (spec §7.4, D-4, D-5):
 *   - The event UTxO is a reference input and must be `OnSale`, and the tx
 *     must end before its `eventDate` (L2.10): once cancelled, a listed ticket
 *     cannot be bought (it carries a refund, D-2).
 *   - Aggregated payments to seller (`price`), organizer (`originalPrice * resaleFee / BP`),
 *     and platform (`originalPrice * config.resaleFeeBp / BP`).
 *   - Supports price = 0n (transfer).
 *   - Omits zero-amount outputs and pads small non-zero outputs to min-UTxO (X-6).
 */
export function buildBuyResaleParts(input: {
  ticket: TicketDatum;
  ticketUtxo: UTxO;
  settingsUtxo: UTxO;
  config: PlatformConfig;
  event: EventDatum;
  eventUtxo: UTxO;
  buyer: Party;
  sellerAddress: string;
  organizerAddress: string;
  platformAddress: string;
  scripts: ResolvedScripts;
  now: number;
  ticketsReferenceScript?: OutRef;
  protocolParams?: MinUtxoParams;
}): { parts: TxPart[]; nextTicketDatum: TicketDatum; quote: ResaleQuote } {
  const { ticket, config, event, buyer, now } = input;
  if (config.paused) throw new PlatformPausedError();
  if (ticket.listed === null) {
    throw new TicketNotListedError(ticket.eventPolicy, ticket.number);
  }
  if (event.eventPolicy !== ticket.eventPolicy) {
    throw new ValidationError("Event UTxO belongs to another event.");
  }
  if (event.status !== "OnSale") {
    throw new InvalidEventStateError(
      `Event ${event.eventPolicy} is ${event.status}, not OnSale.`,
    );
  }
  if (now >= ticket.resaleClose || now >= event.eventDate) {
    throw new InvalidEventStateError("Resale window has closed.");
  }
  // `tickets.BuyResale` stores `buyer` as the new owner without checking its
  // length (lot.Buy does): a key that is not 28 bytes can never sign, so the
  // ticket would be locked for good.
  if (!BUYER_PKH_RE.test(buyer.pkh)) {
    throw new ValidationError(`Buyer must be a 28-byte hex key hash, got "${buyer.pkh}".`);
  }
  if (buyer.address !== undefined) {
    assertKeyAddress(buyer.address, input.scripts.networkId);
  }

  const quote = calculateResaleQuote({
    ticket,
    config,
    sellerAddress: input.sellerAddress,
    organizerAddress: input.organizerAddress,
    platformAddress: input.platformAddress,
    protocolParams: input.protocolParams,
  });

  const nextTicketDatum: TicketDatum = {
    ...ticket,
    owner: buyer.pkh,
    listed: null,
  };
  const validUntil = Math.min(
    ticket.resaleClose - 1_000,
    event.eventDate - 1_000,
    now + DEFAULT_TTL_MS,
  );

  // Aggregate payouts by address so same-party payouts (e.g. seller == organizer)
  // combine cleanly into a single output (§7.0).
  const payouts = new Map<string, Lovelace>();
  const addPayout = (address: string, amount: Lovelace) => {
    if (amount <= 0n) return;
    payouts.set(address, (payouts.get(address) ?? 0n) + amount);
  };
  addPayout(input.sellerAddress, quote.sellerPayout);
  addPayout(input.organizerAddress, quote.organizerFee);
  addPayout(input.platformAddress, quote.platformFee);

  const payoutOutputs: TxPart[] = [];
  for (const [address, amount] of payouts.entries()) {
    const pad = feePaddingFor(amount, address, input.protocolParams);
    payoutOutputs.push(
      output({
        address,
        value: { lovelace: amount + pad },
        label: `payout-${address.slice(0, 12)}`,
      }),
    );
  }

  const parts: TxPart[] = [
    spend.plutus({
      utxo: input.ticketUtxo,
      script: ticketsScriptSource(input.scripts, input.ticketsReferenceScript),
      redeemer: { data: ticketActionToData({ kind: "BuyResale", buyer: buyer.pkh }) },
      label: "ticket",
    }),
    referenceInput({ utxo: input.settingsUtxo, label: "settings" }),
    referenceInput({ utxo: input.eventUtxo, label: "event" }),
    output({
      address: input.scripts.tickets.address,
      value: utxoToValue(input.ticketUtxo),
      datum: { type: "inline", data: ticketDatumToData(nextTicketDatum) },
      label: "ticketContinuation",
    }),
    ...payoutOutputs,
    validity({ until: validUntil }),
  ];

  return { parts, nextTicketDatum, quote };
}

async function fetchEventUtxo(
  provider: ChainProvider,
  scripts: ResolvedScripts,
  eventPolicy: PolicyId,
): Promise<{ eventUtxo: UTxO; event: EventDatum }> {
  const utxos = await provider.fetchAddressUTxOs(
    scripts.event.address,
    eventPolicy + EVENT_TOKEN_NAME,
  );
  const eventUtxo = utxos.find((u) => u.output.plutusData !== undefined);
  if (!eventUtxo) throw new EventNotFoundError(eventPolicy);
  return { eventUtxo, event: decodeEventDatum(eventUtxo.output.plutusData!) };
}

async function fetchTicketUtxo(
  provider: ChainProvider,
  scripts: ResolvedScripts,
  eventPolicy: PolicyId,
  number: number,
): Promise<{ ticketUtxo: UTxO; ticket: TicketDatum }> {
  const unit = eventPolicy + userTokenName(number);
  const utxos = await provider.fetchAddressUTxOs(scripts.tickets.address, unit);
  const ticketUtxo = utxos.find((u) => u.output.plutusData !== undefined);
  if (!ticketUtxo) throw new TicketNotFoundError(eventPolicy, number);
  return { ticketUtxo, ticket: decodeTicketDatum(ticketUtxo.output.plutusData!) };
}

export async function buildListTicketTx(input: {
  provider: ChainProvider;
  wallet: TxWallet;
  network: NetworkInput;
  scripts: ResolvedScripts;
  eventPolicy: PolicyId;
  number: number;
  price: Lovelace;
  ticketsReferenceScript?: OutRef;
  now?: number;
}): Promise<BuiltTx> {
  const [{ ticketUtxo, ticket }, settingsUtxo] = await Promise.all([
    fetchTicketUtxo(input.provider, input.scripts, input.eventPolicy, input.number),
    findSettingsUtxo(input.provider, input.scripts.settingsRef),
  ]);
  if (!settingsUtxo) throw new ValidationError("Settings UTxO not found.");
  const { state } = decodePlatformSettingsDatum(settingsUtxo.output.plutusData!);
  const now = input.now ?? (await chainTime(input.provider));
  const { parts } = buildListTicketParts({
    ticket,
    ticketUtxo,
    settingsUtxo,
    config: state.current,
    price: input.price,
    scripts: input.scripts,
    now,
    ticketsReferenceScript: input.ticketsReferenceScript,
  });
  return new TxBuilder({ network: input.network, provider: input.provider }).build(
    parts,
    { payer: protectReferenceScriptsWallet(input.wallet) },
  );
}

export async function buildUnlistTicketTx(input: {
  provider: ChainProvider;
  wallet: TxWallet;
  network: NetworkInput;
  scripts: ResolvedScripts;
  eventPolicy: PolicyId;
  number: number;
  ticketsReferenceScript?: OutRef;
}): Promise<BuiltTx> {
  const { ticketUtxo, ticket } = await fetchTicketUtxo(
    input.provider,
    input.scripts,
    input.eventPolicy,
    input.number,
  );
  const { parts } = buildUnlistTicketParts({
    ticket,
    ticketUtxo,
    scripts: input.scripts,
    ticketsReferenceScript: input.ticketsReferenceScript,
  });
  return new TxBuilder({ network: input.network, provider: input.provider }).build(
    parts,
    { payer: protectReferenceScriptsWallet(input.wallet) },
  );
}

export async function buildBuyResaleTx(input: {
  provider: ChainProvider;
  wallet: TxWallet;
  network: NetworkInput;
  scripts: ResolvedScripts;
  eventPolicy: PolicyId;
  number: number;
  buyer: Party;
  sellerAddress: string;
  organizerAddress: string;
  platformAddress: string;
  ticketsReferenceScript?: OutRef;
  now?: number;
}): Promise<{ built: BuiltTx; quote: ResaleQuote }> {
  const [{ ticketUtxo, ticket }, settingsUtxo, { eventUtxo, event }] =
    await Promise.all([
      fetchTicketUtxo(input.provider, input.scripts, input.eventPolicy, input.number),
      findSettingsUtxo(input.provider, input.scripts.settingsRef),
      fetchEventUtxo(input.provider, input.scripts, input.eventPolicy),
    ]);
  if (!settingsUtxo) throw new ValidationError("Settings UTxO not found.");
  const { state } = decodePlatformSettingsDatum(settingsUtxo.output.plutusData!);
  const now = input.now ?? (await chainTime(input.provider));
  const { parts, quote } = buildBuyResaleParts({
    ticket,
    ticketUtxo,
    settingsUtxo,
    config: state.current,
    event,
    eventUtxo,
    buyer: input.buyer,
    sellerAddress: input.sellerAddress,
    organizerAddress: input.organizerAddress,
    platformAddress: input.platformAddress,
    scripts: input.scripts,
    now,
    ticketsReferenceScript: input.ticketsReferenceScript,
  });
  const built = await new TxBuilder({
    network: input.network,
    provider: input.provider,
  }).build(parts, { payer: protectReferenceScriptsWallet(input.wallet) });
  return { built, quote };
}
