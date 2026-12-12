import {
  type BuiltTx,
  type Data,
  deserializeAddress,
  mConStr0,
  mint,
  type NetworkInput,
  output,
  referenceInput,
  spend,
  TxBuilder,
  type TxPart,
  type TxWallet,
  type UTxO,
} from "@meshsdk/core";
import {
  type BuyQuote,
  type EscrowDatum,
  EVENT_TOKEN_NAME,
  type EventDatum,
  EventNotFoundError,
  InvalidEventStateError,
  LOT_TOKEN_NAME,
  LotContentionError,
  type LotDatum,
  type Party,
  type PlatformConfig,
  PlatformPausedError,
  type PolicyId,
  SoldOutError,
  StaleReferenceError,
  type TicketDatum,
  ValidationError,
  ticketVouchers,
  voucherTokenName,
} from "zanahoria-shared/domain";

import {
  type ChainProvider,
  findSettingsUtxo,
  LANGUAGE_VERSION,
} from "../blueprint.js";
import { utf8ToHex } from "../bytes.js";
import {
  cip68DatumToData,
  decodeEventDatum,
  decodeLotDatum,
  escrowDatumToData,
  lotActionToData,
  lotDatumToData,
  mintActionToData,
  ticketDatumToData,
} from "../codec.js";
import type { OutRef } from "../deployment.js";
import {
  maxPrice,
  referenceTokenName,
  userTokenName,
} from "../formulas.js";
import { decodePlatformSettingsDatum } from "../platform.js";
import { protectReferenceScriptsWallet } from "./payer.js";
import { calculateBuyQuote, type MinUtxoParams } from "../quote.js";
import type { ResolvedScripts } from "../scripts.js";
import { MAX_SAFE_TX_BYTES } from "./createEvent.js";

export type LotCandidate = {
  utxo: UTxO;
  datum: LotDatum;
};

/**
 * Pick a random lot that still has remaining capacity (`sold < last - first + 1`).
 * Throws `SoldOutError` when every lot is full (EC-L3-08).
 */
export function pickAvailableLot(
  lots: readonly LotCandidate[],
  eventPolicy: PolicyId,
  rng: () => number = Math.random,
): LotCandidate & { nextNumber: number } {
  const available = lots.filter(
    (l) => l.datum.sold < l.datum.last - l.datum.first + 1,
  );
  if (available.length === 0) {
    throw new SoldOutError(eventPolicy);
  }
  const idx = Math.min(
    available.length - 1,
    Math.max(0, Math.floor(rng() * available.length)),
  );
  const chosen = available[idx]!;
  return {
    ...chosen,
    nextNumber: chosen.datum.first + chosen.datum.sold,
  };
}

/**
 * Assert that a buyer address is a payment-key address (not a script address)
 * matching the expected `networkId` (X-11, X-15, EC-L3-19).
 */
export function assertKeyAddress(address: string, expectedNetworkId: 0 | 1): void {
  const isMainnetPrefix = address.startsWith("addr1");
  const isTestnetPrefix = address.startsWith("addr_test1");
  if (!isMainnetPrefix && !isTestnetPrefix) {
    throw new ValidationError(`Invalid bech32 payment address: ${address}`);
  }
  const actualNetworkId: 0 | 1 = isMainnetPrefix ? 1 : 0;
  if (actualNetworkId !== expectedNetworkId) {
    throw new ValidationError(
      `Address network mismatch: expected networkId=${expectedNetworkId}, got ${actualNetworkId} (X-15).`,
    );
  }
  const parsed = deserializeAddress(address);
  if (!parsed.pubKeyHash || parsed.scriptHash) {
    throw new ValidationError(
      "Buyer address must use a verification key credential, not a script credential (X-11).",
    );
  }
}

export type BuyTicketPartsInput = {
  event: EventDatum;
  eventUtxo: UTxO;
  settingsUtxo: UTxO;
  lot: LotDatum;
  lotUtxo: UTxO;
  config: PlatformConfig;
  buyer: Party;
  platformAddress: string;
  scripts: ResolvedScripts;
  /** Inline policy code when the event UTxO does not carry `scriptRef`. */
  eventPolicyCode?: string;
  /** Optional reference script UTxO for the global `lot` validator (X-4). */
  lotReferenceScript?: OutRef;
  /** Optional CIP-68 metadata for the 100 reference NFT (D-9). */
  cip68Metadata?: Map<string, Data>;
  protocolParams?: MinUtxoParams;
};

export type BuyTicketPartsResult = {
  parts: TxPart[];
  number: number;
  quote: BuyQuote;
  ticketDatum: TicketDatum;
  escrowDatum: EscrowDatum;
  nextLotDatum: LotDatum;
};

/**
 * Pure builder producing Mesh 2 `TxPart[]` for `lot.Buy` + `MintTicket`
 * (spec §7.3 / §9).
 */
export function buildBuyTicketParts(
  input: BuyTicketPartsInput,
): BuyTicketPartsResult {
  const { event, config, lot, buyer, scripts } = input;
  const E = event.eventPolicy;

  if (config.paused) {
    throw new PlatformPausedError();
  }
  if (event.status !== "OnSale") {
    throw new InvalidEventStateError(
      `Event ${E} is ${event.status}, not OnSale.`,
    );
  }
  if (buyer.address !== undefined) {
    assertKeyAddress(buyer.address, scripts.networkId);
  }

  const capacity = lot.last - lot.first + 1;
  if (lot.sold >= capacity) {
    throw new SoldOutError(E);
  }

  const n = lot.first + lot.sold;
  const v = event.vouchersPerTicket;

  const quote = calculateBuyQuote({
    event,
    config,
    ticketsAddress: scripts.tickets.address,
    referenceAddress: scripts.ticketReference.address,
    platformAddress: input.platformAddress,
    nextNumber: n,
    cip68Metadata: input.cip68Metadata,
    protocolParams: input.protocolParams,
  });

  const nextLotDatum: LotDatum = { ...lot, sold: lot.sold + 1 };
  const ticketDatum: TicketDatum = {
    eventPolicy: E,
    number: n,
    owner: buyer.pkh,
    organizer: event.organizer,
    currency: event.currency,
    originalPrice: event.ticketPrice,
    maxPrice: maxPrice(event.ticketPrice, event.maxResaleSurcharge),
    resaleFee: event.resaleFee,
    resaleClose: event.eventDate,
    withdrawFrom: event.distributionDate,
    listed: null,
  };
  const escrowDatum: EscrowDatum = {
    eventPolicy: E,
    buyer: buyer.pkh,
    number: n,
    amount: event.ticketPrice,
  };

  const lotLovelace = BigInt(
    input.lotUtxo.output.amount.find((a) => a.unit === "lovelace")?.quantity ??
      "2000000",
  );

  const userName = userTokenName(n);
  const refName = referenceTokenName(n);

  const mintAssets: Record<string, bigint> = {
    [userName]: 1n,
    [refName]: 1n,
  };
  const ticketValue: Record<string, bigint> = {
    [E + userName]: 1n,
  };
  // The round-robin of spec §7.3 (L2.12), which lot.Buy checks exactly.
  for (const [code, q] of ticketVouchers(event.vouchers, v, n)) {
    const name = voucherTokenName(code);
    mintAssets[name] = (mintAssets[name] ?? 0n) + q;
    ticketValue[E + name] = (ticketValue[E + name] ?? 0n) + q;
  }

  const metadata =
    input.cip68Metadata ??
    new Map<string, Data>([
      [utf8ToHex("name"), utf8ToHex(`Carrot #${n}`)],
    ]);

  const lotScriptSource = input.lotReferenceScript
    ? {
        reference: {
          txHash: input.lotReferenceScript.txHash,
          outputIndex: input.lotReferenceScript.outputIndex,
        },
        version: LANGUAGE_VERSION,
      }
    : { code: scripts.lot.code, version: LANGUAGE_VERSION };

  const policyScriptSource = input.eventUtxo.output.scriptRef
    ? {
        reference: input.eventUtxo,
        version: LANGUAGE_VERSION,
      }
    : input.eventPolicyCode
      ? { code: input.eventPolicyCode, version: LANGUAGE_VERSION }
      : null;

  if (!policyScriptSource) {
    throw new ValidationError(
      "Event UTxO has no scriptRef and no inline eventPolicyCode was provided.",
    );
  }

  const parts: TxPart[] = [
    spend.plutus({
      utxo: input.lotUtxo,
      script: lotScriptSource,
      redeemer: { data: lotActionToData({ kind: "Buy", buyer: buyer.pkh }) },
      label: "lot",
    }),
    referenceInput({ utxo: input.eventUtxo, label: "event" }),
    referenceInput({ utxo: input.settingsUtxo, label: "settings" }),
    mint.plutus({
      script: policyScriptSource,
      policyId: E,
      redeemer: { data: mintActionToData({ kind: "MintTicket" }) },
      assets: mintAssets,
    }),
    // 1. Lot continuation
    output({
      address: scripts.lot.address,
      value: { lovelace: lotLovelace, [E + LOT_TOKEN_NAME]: 1n },
      datum: { type: "inline", data: lotDatumToData(nextLotDatum) },
      label: "lotContinuation",
    }),
    // 2. Ticket output (222 + vouchers)
    output({
      address: scripts.tickets.address,
      value: ticketValue,
      datum: { type: "inline", data: ticketDatumToData(ticketDatum) },
      label: "ticket",
    }),
    // 3. CIP-68 reference output (100)
    output({
      address: scripts.ticketReference.address,
      value: { [E + refName]: 1n },
      datum: {
        type: "inline",
        data: cip68DatumToData({
          metadata,
          version: 1,
          extra: mConStr0([]),
        }),
      },
      label: "ticketReference",
    }),
    // 4. Escrow output (ADA only >= ticket_price)
    output({
      address: scripts.escrow.address,
      value: { lovelace: event.ticketPrice },
      datum: { type: "inline", data: escrowDatumToData(escrowDatum) },
      label: "escrow",
    }),
  ];

  // 5. Platform fee output (omitted when fee === 0n, X-6)
  const totalFeeOut = quote.breakdown.platformFee + quote.breakdown.feePadding;
  if (totalFeeOut > 0n) {
    parts.push(
      output({
        address: input.platformAddress,
        value: { lovelace: totalFeeOut },
        label: "platformFee",
      }),
    );
  }

  return {
    parts,
    number: n,
    quote,
    ticketDatum,
    escrowDatum,
    nextLotDatum,
  };
}

function isContentionError(err: unknown): boolean {
  if (err instanceof LotContentionError || err instanceof StaleReferenceError) {
    return true;
  }
  if (!(err instanceof Error)) return false;
  return /unknown transaction input|badinputsutxo|already spent|utxo.*not found|stale/i.test(
    err.message,
  );
}

/**
 * Bounded retry helper for lot contention and stale event/settings references
 * (X-7, EC-L3-07). Never retries terminal domain errors (`SoldOutError`,
 * `PlatformPausedError`, `ValidationError`).
 */
export async function withBuyRetry<T>(
  eventPolicy: PolicyId,
  attemptFn: (attempt: number) => Promise<T>,
  options: { maxAttempts?: number } = {},
): Promise<T> {
  const maxAttempts = options.maxAttempts ?? 4;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await attemptFn(attempt);
    } catch (err) {
      if (!isContentionError(err)) throw err;
      if (attempt >= maxAttempts) {
        throw new LotContentionError(eventPolicy, maxAttempts);
      }
    }
  }
  throw new LotContentionError(eventPolicy, maxAttempts);
}

export type BuildBuyTicketTxResult = {
  built: BuiltTx;
  number: number;
  quote: BuyQuote;
  txBytes: number;
};

/**
 * Build an unsigned `Buy` transaction with automatic lot selection and bounded
 * retry on contention / stale references (L3.8 / M1).
 */
export async function buildBuyTicketTx(input: {
  provider: ChainProvider;
  wallet: TxWallet;
  network: NetworkInput;
  scripts: ResolvedScripts;
  eventPolicy: PolicyId;
  buyer: Party;
  platformAddress: string;
  lotReferenceScript?: OutRef;
  eventPolicyCode?: string;
  cip68Metadata?: Map<string, Data>;
  maxAttempts?: number;
}): Promise<BuildBuyTicketTxResult> {
  const { provider, wallet, network, scripts, eventPolicy } = input;
  const builder = new TxBuilder({ network, provider });

  return withBuyRetry(
    eventPolicy,
    async () => {
      const [eventUtxos, lotUtxos, settingsUtxo] = await Promise.all([
        provider.fetchAddressUTxOs(
          scripts.event.address,
          eventPolicy + EVENT_TOKEN_NAME,
        ),
        provider.fetchAddressUTxOs(
          scripts.lot.address,
          eventPolicy + LOT_TOKEN_NAME,
        ),
        findSettingsUtxo(provider, scripts.settingsRef),
      ]);

      const eventUtxo = eventUtxos.find((u) => u.output.plutusData !== undefined);
      if (!eventUtxo) throw new EventNotFoundError(eventPolicy);
      if (!settingsUtxo) {
        throw new ValidationError("Settings UTxO not found on chain.");
      }

      const event = decodeEventDatum(eventUtxo.output.plutusData!);
      const { state } = decodePlatformSettingsDatum(settingsUtxo.output.plutusData!);

      if (state.current.paused) {
        throw new PlatformPausedError();
      }
      if (event.status !== "OnSale") {
        throw new InvalidEventStateError(
          `Event ${eventPolicy} is ${event.status}, not OnSale.`,
        );
      }

      const candidates: LotCandidate[] = [];
      for (const u of lotUtxos) {
        if (!u.output.plutusData) continue;
        try {
          const datum = decodeLotDatum(u.output.plutusData);
          if (datum.eventPolicy === eventPolicy) {
            candidates.push({ utxo: u, datum });
          }
        } catch {
          // ignore garbage UTxO (X-13)
        }
      }

      const chosen = pickAvailableLot(candidates, eventPolicy);
      const { parts, number, quote } = buildBuyTicketParts({
        event,
        eventUtxo,
        settingsUtxo,
        lot: chosen.datum,
        lotUtxo: chosen.utxo,
        config: state.current,
        buyer: input.buyer,
        platformAddress: input.platformAddress,
        scripts,
        eventPolicyCode: input.eventPolicyCode,
        lotReferenceScript: input.lotReferenceScript,
        cip68Metadata: input.cip68Metadata,
      });

      const built = await builder.build(parts, {
        payer: protectReferenceScriptsWallet(wallet),
      });
      const txBytes = built.tx.length / 2;
      if (txBytes > MAX_SAFE_TX_BYTES) {
        throw new ValidationError(
          `Buy transaction size (${txBytes} bytes) exceeds safe limit (${MAX_SAFE_TX_BYTES} bytes).`,
        );
      }

      return { built, number, quote, txBytes };
    },
    { maxAttempts: input.maxAttempts },
  );
}
