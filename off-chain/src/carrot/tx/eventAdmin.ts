import {
  type BuiltTx,
  guard,
  mint,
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
  DEFAULT_VOUCHER_CODE,
  EVENT_TOKEN_NAME,
  type EventAction,
  type EventDatum,
  EventNotFoundError,
  InvalidEventStateError,
  LOT_TOKEN_NAME,
  type LotDatum,
  type PolicyId,
  ValidationError,
  voucherCodesSchema,
  type VerificationKeyHash,
} from "zanahoria-shared/domain";

import { chainTime } from "../../settings.js";
import { type ChainProvider, LANGUAGE_VERSION } from "../blueprint.js";
import { protectReferenceScriptsWallet } from "./payer.js";
import {
  decodeEventDatum,
  decodeLotDatum,
  eventActionToData,
  eventDatumToData,
  lotActionToData,
  mintActionToData,
} from "../codec.js";
import type { OutRef } from "../deployment.js";
import { estimateMinUtxo } from "../quote.js";
import type { ResolvedScripts } from "../scripts.js";
import type { LotCandidate } from "./buyTicket.js";

const DEFAULT_TTL_MS = 300_000;

function eventLovelace(utxo: UTxO): bigint {
  return BigInt(
    utxo.output.amount.find((a) => a.unit === "lovelace")?.quantity ?? "2000000",
  );
}

function eventScriptSource(
  scripts: ResolvedScripts,
  eventReferenceScript?: OutRef,
) {
  return eventReferenceScript
    ? {
        reference: {
          txHash: eventReferenceScript.txHash,
          outputIndex: eventReferenceScript.outputIndex,
        },
        version: LANGUAGE_VERSION,
      }
    : { code: scripts.event.code, version: LANGUAGE_VERSION };
}

function extractPlutusScriptRef(
  scriptRefHex: string | undefined,
): { code: string; version: "V1" | "V2" | "V3" } | undefined {
  if (!scriptRefHex) return undefined;
  const hex = scriptRefHex.toLowerCase();
  if (hex.startsWith("8203")) return { code: hex.slice(4), version: "V3" };
  if (hex.startsWith("8202")) return { code: hex.slice(4), version: "V2" };
  if (hex.startsWith("8201")) return { code: hex.slice(4), version: "V1" };
  return undefined;
}

function buildEventContinuationParts(params: {
  eventUtxo: UTxO;
  nextEventDatum: EventDatum;
  action: EventAction;
  scripts: ResolvedScripts;
  eventReferenceScript?: OutRef;
  /** Preserve the event policy reference script attached to the event UTxO (§7.2). */
  preserveScriptRefCode?: string;
  requireOrganizer?: boolean;
  validFrom?: number;
  validUntil?: number;
}): TxPart[] {
  const { eventUtxo, nextEventDatum, scripts } = params;
  const E = nextEventDatum.eventPolicy;
  const scriptRef = params.preserveScriptRefCode
    ? { code: params.preserveScriptRefCode, version: LANGUAGE_VERSION }
    : extractPlutusScriptRef(eventUtxo.output.scriptRef);

  const prevLovelace = eventLovelace(eventUtxo);
  const probeOutput = output({
    address: scripts.event.address,
    value: {
      lovelace: prevLovelace,
      [E + EVENT_TOKEN_NAME]: 1n,
    },
    datum: { type: "inline", data: eventDatumToData(nextEventDatum) },
    ...(scriptRef ? { scriptRef } : {}),
    label: "eventContinuation",
  });
  // UpdateVouchers can grow EventDatum (e.g. adding voucher codes), raising
  // min-UTxO above prevLovelace; never drop below prevLovelace (§7.0).
  const minNeeded = estimateMinUtxo(probeOutput);
  const continuationOutput =
    minNeeded > prevLovelace
      ? output({
          address: scripts.event.address,
          value: {
            lovelace: minNeeded,
            [E + EVENT_TOKEN_NAME]: 1n,
          },
          datum: { type: "inline", data: eventDatumToData(nextEventDatum) },
          ...(scriptRef ? { scriptRef } : {}),
          label: "eventContinuation",
        })
      : probeOutput;

  const parts: TxPart[] = [
    spend.plutus({
      utxo: eventUtxo,
      script: eventScriptSource(scripts, params.eventReferenceScript),
      redeemer: { data: eventActionToData(params.action) },
      label: "event",
    }),
    continuationOutput,
  ];

  if (params.requireOrganizer) {
    parts.push(guard.pubKey({ keyHash: nextEventDatum.organizer }));
  }
  if (params.validFrom !== undefined || params.validUntil !== undefined) {
    parts.push(
      validity({
        ...(params.validFrom !== undefined ? { from: params.validFrom } : {}),
        ...(params.validUntil !== undefined ? { until: params.validUntil } : {}),
      }),
    );
  }
  return parts;
}

/** Build parts for `event.MarkAbsent` (spec §7.2). */
export function buildMarkAbsentParts(input: {
  event: EventDatum;
  eventUtxo: UTxO;
  staffPkh: VerificationKeyHash;
  scripts: ResolvedScripts;
  now: number;
  eventReferenceScript?: OutRef;
  preserveScriptRefCode?: string;
}): { parts: TxPart[]; nextEventDatum: EventDatum } {
  const { event, staffPkh, now } = input;
  if (event.status !== "OnSale") {
    throw new InvalidEventStateError(
      `Cannot MarkAbsent when event is ${event.status}.`,
    );
  }
  if (now >= event.distributionDate) {
    throw new InvalidEventStateError(
      "Cannot MarkAbsent at or after distributionDate.",
    );
  }
  const idx = event.staff.findIndex((s) => s.pkh === staffPkh && s.active);
  if (idx === -1) {
    throw new ValidationError(
      `Active staff member ${staffPkh} not found on event ${event.eventPolicy}.`,
    );
  }

  const nextEventDatum: EventDatum = {
    ...event,
    staff: event.staff.map((s, i) => (i === idx ? { ...s, active: false } : s)),
  };
  const validUntil = Math.min(event.distributionDate - 1_000, now + DEFAULT_TTL_MS);

  const parts = buildEventContinuationParts({
    eventUtxo: input.eventUtxo,
    nextEventDatum,
    action: { kind: "MarkAbsent", staffPkh },
    scripts: input.scripts,
    eventReferenceScript: input.eventReferenceScript,
    preserveScriptRefCode: input.preserveScriptRefCode,
    requireOrganizer: true,
    validUntil,
  });

  return { parts, nextEventDatum };
}

/** Build parts for `event.UpdateVouchers` (stretch, spec §7.2). */
export function buildUpdateVouchersParts(input: {
  event: EventDatum;
  eventUtxo: UTxO;
  amount: number;
  /**
   * New voucher codes (hex, L2.12). Omitted: none when `amount == 0`, else the
   * event's current codes, or `[DEFAULT_VOUCHER_CODE]` if it has none.
   */
  vouchers?: string[];
  scripts: ResolvedScripts;
  eventReferenceScript?: OutRef;
  preserveScriptRefCode?: string;
}): { parts: TxPart[]; nextEventDatum: EventDatum } {
  const { event, amount } = input;
  if (event.status !== "OnSale") {
    throw new InvalidEventStateError(
      `Cannot UpdateVouchers when event is ${event.status}.`,
    );
  }
  if (!Number.isInteger(amount) || amount < 0) {
    throw new ValidationError("vouchersPerTicket amount must be an integer >= 0.");
  }

  const vouchers =
    input.vouchers ??
    (amount === 0 ? [] : event.vouchers.length > 0 ? event.vouchers : [DEFAULT_VOUCHER_CODE]);
  if (!voucherCodesSchema.safeParse(vouchers).success) {
    throw new ValidationError("vouchers must be at most 10 codes of 1 to 16 bytes (hex).");
  }
  if ((vouchers.length === 0) !== (amount === 0)) {
    throw new ValidationError("vouchers must be empty if and only if the amount is 0.");
  }

  const nextEventDatum: EventDatum = { ...event, vouchersPerTicket: amount, vouchers };
  const parts = buildEventContinuationParts({
    eventUtxo: input.eventUtxo,
    nextEventDatum,
    action: { kind: "UpdateVouchers", vouchers, amount },
    scripts: input.scripts,
    eventReferenceScript: input.eventReferenceScript,
    preserveScriptRefCode: input.preserveScriptRefCode,
    requireOrganizer: true,
  });
  return { parts, nextEventDatum };
}

/** Build parts for `event.Cancel` (spec §7.2, D-6: before eventDate). */
export function buildCancelEventParts(input: {
  event: EventDatum;
  eventUtxo: UTxO;
  scripts: ResolvedScripts;
  now: number;
  eventReferenceScript?: OutRef;
  preserveScriptRefCode?: string;
}): { parts: TxPart[]; nextEventDatum: EventDatum } {
  const { event, now } = input;
  if (event.status !== "OnSale") {
    throw new InvalidEventStateError(
      `Cannot Cancel when event is ${event.status}.`,
    );
  }
  if (now >= event.eventDate) {
    throw new InvalidEventStateError(
      "Cannot Cancel at or after eventDate (D-6).",
    );
  }

  const nextEventDatum: EventDatum = { ...event, status: "Cancelled" };
  const validUntil = Math.min(event.eventDate - 1_000, now + DEFAULT_TTL_MS);

  const parts = buildEventContinuationParts({
    eventUtxo: input.eventUtxo,
    nextEventDatum,
    action: { kind: "Cancel" },
    scripts: input.scripts,
    eventReferenceScript: input.eventReferenceScript,
    preserveScriptRefCode: input.preserveScriptRefCode,
    requireOrganizer: true,
    validUntil,
  });
  return { parts, nextEventDatum };
}

/** Build parts for `event.Distribute` (spec §7.2: after distributionDate, no signature). */
export function buildDistributeParts(input: {
  event: EventDatum;
  eventUtxo: UTxO;
  scripts: ResolvedScripts;
  now: number;
  eventReferenceScript?: OutRef;
  preserveScriptRefCode?: string;
}): { parts: TxPart[]; nextEventDatum: EventDatum } {
  const { event, now } = input;
  if (event.status !== "OnSale") {
    throw new InvalidEventStateError(
      `Cannot Distribute when event is ${event.status}.`,
    );
  }
  if (now < event.distributionDate) {
    throw new InvalidEventStateError(
      "Cannot Distribute before distributionDate.",
    );
  }

  const nextEventDatum: EventDatum = { ...event, status: "Distributing" };
  const parts = buildEventContinuationParts({
    eventUtxo: input.eventUtxo,
    nextEventDatum,
    action: { kind: "Distribute" },
    scripts: input.scripts,
    eventReferenceScript: input.eventReferenceScript,
    preserveScriptRefCode: input.preserveScriptRefCode,
    requireOrganizer: false,
    validFrom: Math.ceil(event.distributionDate / 1_000) * 1_000,
  });
  return { parts, nextEventDatum };
}

/**
 * Maximum lots closed per `CloseLot` transaction.
 *
 * Each `lot.CloseLot` spend scans the transaction inputs, so the batch cost
 * grows faster than the number of lots. On preprod 20 lots consumed 14.79 M
 * memory units. A cap of 16 leaves
 * room for wallet inputs and changes to protocol parameters.
 */
export const MAX_CLOSE_LOTS_PER_TX = 16;

/**
 * Build parts for `lot.CloseLot` + `BurnLot` (spec §7.3, D-11: closes several
 * eligible lots in one transaction, at most `maxLots` of them so the tx stays
 * within the ExUnits budget; call again while closable lots remain).
 */
export function buildCloseLotsParts(input: {
  event: EventDatum;
  eventUtxo: UTxO;
  lots: readonly LotCandidate[];
  scripts: ResolvedScripts;
  now: number;
  lotReferenceScript?: OutRef;
  eventPolicyCode?: string;
  /** Defaults to `MAX_CLOSE_LOTS_PER_TX`. */
  maxLots?: number;
}): { parts: TxPart[]; closedCount: number; remainingCount: number } {
  const { event, eventUtxo, lots, scripts, now } = input;
  const maxLots = input.maxLots ?? MAX_CLOSE_LOTS_PER_TX;
  if (!Number.isInteger(maxLots) || maxLots < 1) {
    throw new ValidationError("maxLots must be a positive integer.");
  }
  const isCancelled = event.status === "Cancelled";
  const isAfterEvent = now >= event.eventDate;

  const eligible = lots.filter((l) => {
    const isFull = l.datum.sold === l.datum.last - l.datum.first + 1;
    return isFull || isCancelled || isAfterEvent;
  });
  if (eligible.length === 0) {
    throw new InvalidEventStateError(
      "No lots are eligible to close (requires sold out, Cancelled, or after eventDate).",
    );
  }
  const closable = eligible.slice(0, maxLots);

  const needsAfterEventBound = closable.some(
    (l) => l.datum.sold < l.datum.last - l.datum.first + 1 && !isCancelled,
  );

  const lotScriptSource = input.lotReferenceScript
    ? {
        reference: {
          txHash: input.lotReferenceScript.txHash,
          outputIndex: input.lotReferenceScript.outputIndex,
        },
        version: LANGUAGE_VERSION,
      }
    : { code: scripts.lot.code, version: LANGUAGE_VERSION };

  const policyScriptSource = eventUtxo.output.scriptRef
    ? {
        reference: eventUtxo,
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
    ...closable.map((l, idx) =>
      spend.plutus({
        utxo: l.utxo,
        script: lotScriptSource,
        redeemer: { data: lotActionToData({ kind: "CloseLot" }) },
        label: `closeLot-${idx}`,
      }),
    ),
    referenceInput({ utxo: eventUtxo, label: "event" }),
    mint.plutus({
      script: policyScriptSource,
      policyId: event.eventPolicy,
      redeemer: { data: mintActionToData({ kind: "BurnLot" }) },
      assets: { [LOT_TOKEN_NAME]: -BigInt(closable.length) },
    }),
    guard.pubKey({ keyHash: event.organizer }),
  ];

  if (needsAfterEventBound) {
    parts.push(validity({ from: Math.ceil(event.eventDate / 1_000) * 1_000 }));
  }

  return {
    parts,
    closedCount: closable.length,
    remainingCount: eligible.length - closable.length,
  };
}

type EventAdminContext = {
  provider: ChainProvider;
  wallet: TxWallet;
  network: NetworkInput;
  scripts: ResolvedScripts;
  eventPolicy: PolicyId;
  eventReferenceScript?: OutRef;
  lotReferenceScript?: OutRef;
  eventPolicyCode?: string;
  now?: number;
};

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

export async function buildMarkAbsentTx(
  ctx: EventAdminContext & { staffPkh: VerificationKeyHash },
): Promise<BuiltTx> {
  const { eventUtxo, event } = await fetchEventUtxo(
    ctx.provider,
    ctx.scripts,
    ctx.eventPolicy,
  );
  const now = ctx.now ?? (await chainTime(ctx.provider));
  const { parts } = buildMarkAbsentParts({
    event,
    eventUtxo,
    staffPkh: ctx.staffPkh,
    scripts: ctx.scripts,
    now,
    eventReferenceScript: ctx.eventReferenceScript,
    preserveScriptRefCode: ctx.eventPolicyCode,
  });
  return new TxBuilder({ network: ctx.network, provider: ctx.provider }).build(
    parts,
    { payer: protectReferenceScriptsWallet(ctx.wallet) },
  );
}

export async function buildUpdateVouchersTx(
  ctx: EventAdminContext & { amount: number; vouchers?: string[] },
): Promise<BuiltTx> {
  const { eventUtxo, event } = await fetchEventUtxo(
    ctx.provider,
    ctx.scripts,
    ctx.eventPolicy,
  );
  const { parts } = buildUpdateVouchersParts({
    event,
    eventUtxo,
    amount: ctx.amount,
    vouchers: ctx.vouchers,
    scripts: ctx.scripts,
    eventReferenceScript: ctx.eventReferenceScript,
    preserveScriptRefCode: ctx.eventPolicyCode,
  });
  return new TxBuilder({ network: ctx.network, provider: ctx.provider }).build(
    parts,
    { payer: protectReferenceScriptsWallet(ctx.wallet) },
  );
}

export async function buildCancelEventTx(
  ctx: EventAdminContext,
): Promise<BuiltTx> {
  const { eventUtxo, event } = await fetchEventUtxo(
    ctx.provider,
    ctx.scripts,
    ctx.eventPolicy,
  );
  const now = ctx.now ?? (await chainTime(ctx.provider));
  const { parts } = buildCancelEventParts({
    event,
    eventUtxo,
    scripts: ctx.scripts,
    now,
    eventReferenceScript: ctx.eventReferenceScript,
    preserveScriptRefCode: ctx.eventPolicyCode,
  });
  return new TxBuilder({ network: ctx.network, provider: ctx.provider }).build(
    parts,
    { payer: protectReferenceScriptsWallet(ctx.wallet) },
  );
}

export async function buildDistributeTx(
  ctx: EventAdminContext,
): Promise<BuiltTx> {
  const { eventUtxo, event } = await fetchEventUtxo(
    ctx.provider,
    ctx.scripts,
    ctx.eventPolicy,
  );
  const now = ctx.now ?? (await chainTime(ctx.provider));
  const { parts } = buildDistributeParts({
    event,
    eventUtxo,
    scripts: ctx.scripts,
    now,
    eventReferenceScript: ctx.eventReferenceScript,
    preserveScriptRefCode: ctx.eventPolicyCode,
  });
  return new TxBuilder({ network: ctx.network, provider: ctx.provider }).build(
    parts,
    { payer: protectReferenceScriptsWallet(ctx.wallet) },
  );
}

export async function buildCloseLotsTx(
  ctx: EventAdminContext & { maxLots?: number },
): Promise<{ built: BuiltTx; closedCount: number; remainingCount: number }> {
  const [{ eventUtxo, event }, lotUtxos] = await Promise.all([
    fetchEventUtxo(ctx.provider, ctx.scripts, ctx.eventPolicy),
    ctx.provider.fetchAddressUTxOs(
      ctx.scripts.lot.address,
      ctx.eventPolicy + LOT_TOKEN_NAME,
    ),
  ]);
  const lots: LotCandidate[] = [];
  for (const u of lotUtxos) {
    if (!u.output.plutusData) continue;
    try {
      const datum: LotDatum = decodeLotDatum(u.output.plutusData);
      if (datum.eventPolicy === ctx.eventPolicy) lots.push({ utxo: u, datum });
    } catch {
      // ignore garbage
    }
  }
  const now = ctx.now ?? (await chainTime(ctx.provider));
  const { parts, closedCount, remainingCount } = buildCloseLotsParts({
    event,
    eventUtxo,
    lots,
    scripts: ctx.scripts,
    now,
    lotReferenceScript: ctx.lotReferenceScript,
    eventPolicyCode: ctx.eventPolicyCode,
    maxLots: ctx.maxLots,
  });
  const built = await new TxBuilder({
    network: ctx.network,
    provider: ctx.provider,
  }).build(parts, { payer: protectReferenceScriptsWallet(ctx.wallet) });
  return { built, closedCount, remainingCount };
}
