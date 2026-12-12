import {
  type Data,
  mConStr0,
  minCoin,
  output,
  type OutputPart,
} from "@meshsdk/core";
import {
  type BuyQuote,
  type EventDatum,
  type Lovelace,
  type PlatformConfig,
  type ResaleQuote,
  type TicketDatum,
  TicketNotListedError,
  ticketVouchers,
  voucherTokenName,
} from "zanahoria-shared/domain";

import { cip68DatumToData, ticketDatumToData } from "./codec.js";
import {
  maxPrice,
  platformFee,
  referenceTokenName,
  resaleFees,
  userTokenName,
} from "./formulas.js";

/** Default Cardano `coinsPerUtxoSize` (lovelace per byte) when not fetched live. */
export const DEFAULT_COINS_PER_UTXO_SIZE = 4310;

export type MinUtxoParams = {
  coinsPerUtxoSize: number;
};

/** Compute the exact Cardano min-UTxO lovelace for a Mesh `OutputPart`. */
export function estimateMinUtxo(
  part: OutputPart,
  protocolParams: MinUtxoParams = { coinsPerUtxoSize: DEFAULT_COINS_PER_UTXO_SIZE },
): Lovelace {
  return minCoin(part, protocolParams);
}

/**
 * Additional lovelace needed to pad an ADA-only payout up to the network
 * min-UTxO. Zero when `amount === 0n` (no output required, X-6) or when
 * `amount` already satisfies min-UTxO.
 */
export function feePaddingFor(
  amount: Lovelace,
  recipientAddress: string,
  protocolParams: MinUtxoParams = { coinsPerUtxoSize: DEFAULT_COINS_PER_UTXO_SIZE },
): Lovelace {
  if (amount <= 0n) return 0n;
  const min = estimateMinUtxo(
    output({ address: recipientAddress, value: {} }),
    protocolParams,
  );
  return amount >= min ? 0n : min - amount;
}

/**
 * Quote a primary ticket purchase (spec §8):
 *   managementCost = platformFee + feePadding + ticketMinUtxo + referenceMinUtxo
 *   total          = ticketPrice + managementCost
 */
export function calculateBuyQuote(input: {
  event: EventDatum;
  config: PlatformConfig;
  ticketsAddress: string;
  referenceAddress: string;
  platformAddress: string;
  nextNumber?: number;
  cip68Metadata?: Map<string, Data>;
  protocolParams?: MinUtxoParams;
}): BuyQuote {
  const { event, config } = input;
  const params = input.protocolParams ?? {
    coinsPerUtxoSize: DEFAULT_COINS_PER_UTXO_SIZE,
  };
  const n = input.nextNumber ?? 1;
  const E = event.eventPolicy;

  const fee = platformFee(event.ticketPrice, config);
  const feePadding = feePaddingFor(fee, input.platformAddress, params);

  const sampleTicketDatum: TicketDatum = {
    eventPolicy: E,
    number: n,
    owner: event.organizer,
    organizer: event.organizer,
    currency: event.currency,
    originalPrice: event.ticketPrice,
    maxPrice: maxPrice(event.ticketPrice, event.maxResaleSurcharge),
    resaleFee: event.resaleFee,
    resaleClose: event.eventDate,
    withdrawFrom: event.distributionDate,
    listed: null,
  };

  const ticketValue: Record<string, bigint> = {
    [E + userTokenName(n)]: 1n,
  };
  for (const [code, q] of ticketVouchers(event.vouchers, event.vouchersPerTicket, n)) {
    ticketValue[E + voucherTokenName(code)] = q;
  }

  const ticketMinUtxo = estimateMinUtxo(
    output({
      address: input.ticketsAddress,
      value: ticketValue,
      datum: { type: "inline", data: ticketDatumToData(sampleTicketDatum) },
    }),
    params,
  );

  const defaultMetadata =
    input.cip68Metadata ??
    new Map<string, Data>([
      [
        Buffer.from("name", "utf-8").toString("hex"),
        Buffer.from(`Carrot #${n}`, "utf-8").toString("hex"),
      ],
    ]);

  const referenceMinUtxo = estimateMinUtxo(
    output({
      address: input.referenceAddress,
      value: { [E + referenceTokenName(n)]: 1n },
      datum: {
        type: "inline",
        data: cip68DatumToData({
          metadata: defaultMetadata,
          version: 1,
          extra: mConStr0([]),
        }),
      },
    }),
    params,
  );

  const managementCost = fee + feePadding + ticketMinUtxo + referenceMinUtxo;

  return {
    ticketPrice: event.ticketPrice,
    managementCost,
    total: event.ticketPrice + managementCost,
    breakdown: {
      platformFee: fee,
      ticketMinUtxo,
      referenceMinUtxo,
      feePadding,
    },
  };
}

/**
 * Quote a secondary-market resale purchase (spec §7.4 / §8, D-4):
 * organizer and platform royalties are computed on `ticket.originalPrice`
 * and padded to min-UTxO when non-zero.
 */
export function calculateResaleQuote(input: {
  ticket: TicketDatum;
  config: PlatformConfig;
  sellerAddress: string;
  organizerAddress: string;
  platformAddress: string;
  protocolParams?: MinUtxoParams;
}): ResaleQuote {
  const { ticket, config } = input;
  if (ticket.listed === null) {
    throw new TicketNotListedError(ticket.eventPolicy, ticket.number);
  }
  const params = input.protocolParams ?? {
    coinsPerUtxoSize: DEFAULT_COINS_PER_UTXO_SIZE,
  };

  const resalePrice = ticket.listed;
  const { organizerFee, platformFee: platFee } = resaleFees(
    ticket.originalPrice,
    ticket.resaleFee,
    config.resaleFeeBp,
  );

  const sellerPadding = feePaddingFor(resalePrice, input.sellerAddress, params);
  const organizerPadding = feePaddingFor(
    organizerFee,
    input.organizerAddress,
    params,
  );
  const platformPadding = feePaddingFor(platFee, input.platformAddress, params);
  const feePadding = sellerPadding + organizerPadding + platformPadding;

  return {
    resalePrice,
    organizerFee,
    platformFee: platFee,
    sellerPayout: resalePrice,
    feePadding,
    total: resalePrice + organizerFee + platFee + feePadding,
  };
}
