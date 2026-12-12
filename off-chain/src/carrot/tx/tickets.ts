import {
  addWitnesses,
  guard,
  mint,
  output,
  referenceInput,
  resolveTxHash,
  spend,
  type TxPart,
  type UTxO,
  validity,
} from "@meshsdk/core";
import {
  type EscrowDatum,
  type EventDatum,
  InvalidEventStateError,
  RefundPendingError,
  StaleReferenceError,
  type TicketDatum,
  TicketListedError,
  UnauthorizedError,
  ValidationError,
  type VerificationKeyHash,
  voucherCodeOf,
  voucherTokenName,
} from "zanahoria-shared/domain";

import { LANGUAGE_VERSION } from "../blueprint.js";
import {
  escrowActionToData,
  mintActionToData,
  referenceActionToData,
  ticketActionToData,
  ticketDatumToData,
} from "../codec.js";
import type { OutRef } from "../deployment.js";
import { referenceTokenName, userTokenName } from "../formulas.js";
import type { ResolvedScripts } from "../scripts.js";

/** Short TTL for 2-signer voucher redemption relay (EC-L3-15: 2 minutes). */
export const REDEEM_TTL_MS = 120_000;

function utxoToValue(utxo: UTxO): Record<string, bigint> {
  const value: Record<string, bigint> = {};
  for (const a of utxo.output.amount) {
    value[a.unit] = (value[a.unit] ?? 0n) + BigInt(a.quantity);
  }
  return value;
}

function scriptSource(code: string, ref?: OutRef) {
  return ref
    ? {
        reference: { txHash: ref.txHash, outputIndex: ref.outputIndex },
        version: LANGUAGE_VERSION,
      }
    : { code, version: LANGUAGE_VERSION };
}

function policySource(eventUtxo?: UTxO, inlineCode?: string) {
  if (eventUtxo?.output.scriptRef) {
    return {
      reference: eventUtxo,
      version: LANGUAGE_VERSION,
    };
  }
  if (inlineCode) {
    return { code: inlineCode, version: LANGUAGE_VERSION };
  }
  throw new ValidationError(
    "Event UTxO has no scriptRef and no inline eventPolicyCode was provided.",
  );
}

/**
 * Verify a transaction's body hash matches the expected hash before adding a
 * co-signature (EC-L3-15). Throws `StaleReferenceError` on mismatch.
 */
export function verifyTxBodyHash(
  unsignedTxHex: string,
  expectedTxBodyHash: string,
): string {
  const actual = resolveTxHash(unsignedTxHex);
  if (actual !== expectedTxBodyHash) {
    throw new StaleReferenceError(
      `Transaction body hash mismatch: expected ${expectedTxBodyHash}, got ${actual}.`,
    );
  }
  return actual;
}

/**
 * Merge partial witness sets (e.g. owner witness + staff witness for Redeem)
 * onto an unsigned transaction CBOR hex.
 */
export async function mergePartialWitnesses(
  unsignedTxHex: string,
  witnessSetsHex: readonly string[],
): Promise<string> {
  let tx = unsignedTxHex;
  for (const w of witnessSetsHex) {
    tx = await addWitnesses(tx, w);
  }
  return tx;
}

/** Voucher quantities of policy `E` in `value`, keyed by asset name (hex). */
function voucherAssets(value: Record<string, bigint>, E: string): Record<string, bigint> {
  const out: Record<string, bigint> = {};
  for (const [unit, q] of Object.entries(value)) {
    if (!unit.startsWith(E)) continue;
    const name = unit.slice(E.length);
    if (voucherCodeOf(name) !== null && q > 0n) out[name] = q;
  }
  return out;
}

/** The only voucher code the ticket holds; fails when it holds none or several. */
function singleVoucherCode(value: Record<string, bigint>, E: string): string {
  const names = Object.keys(voucherAssets(value, E));
  if (names.length !== 1) {
    throw new ValidationError(
      names.length === 0
        ? "The ticket holds no vouchers."
        : "The ticket holds several voucher types: name the code to redeem.",
    );
  }
  return voucherCodeOf(names[0]!)!;
}

/**
 * Build parts for 2-signer voucher redemption (`tickets.Redeem` + `RedeemVoucher`,
 * spec §7.4 / §9, D-7, Invariant 6: NEVER reads Settings).
 */
export function buildRedeemParts(input: {
  event: EventDatum;
  eventUtxo: UTxO;
  ticket: TicketDatum;
  ticketUtxo: UTxO;
  amount: number;
  /**
   * Voucher code (hex) to redeem (L2.12: one type per tx). Optional when the
   * ticket holds a single voucher type.
   */
  code?: string;
  staffPkh: VerificationKeyHash;
  scripts: ResolvedScripts;
  now: number;
  ticketsReferenceScript?: OutRef;
  eventPolicyCode?: string;
}): { parts: TxPart[]; requiredSigners: [VerificationKeyHash, VerificationKeyHash]; remainingVouchers: number } {
  const { event, ticket, amount, staffPkh, now } = input;
  if (!Number.isInteger(amount) || amount <= 0) {
    throw new ValidationError("Redeem amount must be a positive integer.");
  }
  if (ticket.listed !== null) {
    throw new TicketListedError(ticket.eventPolicy, ticket.number);
  }
  if (event.status !== "OnSale") {
    throw new InvalidEventStateError(
      `Cannot redeem vouchers when event is ${event.status}.`,
    );
  }
  if (now >= event.distributionDate) {
    throw new InvalidEventStateError(
      "Cannot redeem vouchers at or after distributionDate.",
    );
  }
  const activeStaff = event.staff.find((s) => s.pkh === staffPkh && s.active);
  if (!activeStaff) {
    throw new UnauthorizedError(
      `Staff ${staffPkh} is not active on event ${event.eventPolicy}.`,
    );
  }
  if (staffPkh === ticket.owner) {
    throw new UnauthorizedError(
      "Staff member cannot co-sign redemption of their own ticket (D-7).",
    );
  }

  const E = ticket.eventPolicy;
  const value = utxoToValue(input.ticketUtxo);
  const code = input.code ?? singleVoucherCode(value, E);
  const voucherName = voucherTokenName(code);
  const voucherUnit = E + voucherName;
  const currentVouchers = Number(value[voucherUnit] ?? 0n);
  if (amount > currentVouchers) {
    throw new ValidationError(
      `Requested ${amount} voucher(s) but only ${currentVouchers} remain.`,
    );
  }

  const remainingVouchers = currentVouchers - amount;
  const nextValue: Record<string, bigint> = { ...value };
  if (remainingVouchers === 0) {
    delete nextValue[voucherUnit];
  } else {
    nextValue[voucherUnit] = BigInt(remainingVouchers);
  }

  const validUntil = Math.min(event.distributionDate - 1_000, now + REDEEM_TTL_MS);

  const parts: TxPart[] = [
    spend.plutus({
      utxo: input.ticketUtxo,
      script: scriptSource(input.scripts.tickets.code, input.ticketsReferenceScript),
      redeemer: { data: ticketActionToData({ kind: "Redeem", code, amount }) },
      label: "ticket",
    }),
    referenceInput({ utxo: input.eventUtxo, label: "event" }),
    mint.plutus({
      script: policySource(input.eventUtxo, input.eventPolicyCode),
      policyId: E,
      redeemer: { data: mintActionToData({ kind: "RedeemVoucher" }) },
      assets: { [voucherName]: -BigInt(amount) },
    }),
    output({
      address: input.scripts.tickets.address,
      value: nextValue,
      datum: { type: "inline", data: ticketDatumToData(ticket) },
      label: "ticketContinuation",
    }),
    guard.pubKey({ keyHash: ticket.owner }),
    guard.pubKey({ keyHash: staffPkh }),
    validity({ until: validUntil }),
  ];

  return {
    parts,
    requiredSigners: [ticket.owner, staffPkh],
    remainingVouchers,
  };
}

/**
 * Build parts for `tickets.Withdraw` (spec §7.4 / §9, Invariant 6: NEVER reads
 * Settings). Releases the 222 token (+ any remaining vouchers) to the owner's
 * wallet after `withdrawFrom` or when the event is `Cancelled`.
 */
export function buildWithdrawTicketParts(input: {
  ticket: TicketDatum;
  ticketUtxo: UTxO;
  ownerAddress: string;
  scripts: ResolvedScripts;
  now: number;
  event?: EventDatum;
  eventUtxo?: UTxO;
  ticketsReferenceScript?: OutRef;
}): { parts: TxPart[] } {
  const { ticket, event, now } = input;
  const isCancelled = event?.status === "Cancelled";
  if (!isCancelled && now < ticket.withdrawFrom) {
    throw new InvalidEventStateError(
      "Ticket can only be withdrawn at/after withdrawFrom or if event is Cancelled.",
    );
  }

  const parts: TxPart[] = [
    spend.plutus({
      utxo: input.ticketUtxo,
      script: scriptSource(input.scripts.tickets.code, input.ticketsReferenceScript),
      redeemer: { data: ticketActionToData({ kind: "Withdraw" }) },
      label: "ticket",
    }),
  ];

  if (isCancelled) {
    if (!input.eventUtxo) {
      throw new ValidationError(
        "eventUtxo reference input is required when withdrawing on a Cancelled event.",
      );
    }
    parts.push(referenceInput({ utxo: input.eventUtxo, label: "event" }));
  } else {
    parts.push(validity({ from: ticket.withdrawFrom }));
  }

  parts.push(
    output({
      address: input.ownerAddress,
      value: utxoToValue(input.ticketUtxo),
      label: "withdrawnTicket",
    }),
    guard.pubKey({ keyHash: ticket.owner }),
  );

  return { parts };
}

/**
 * Build parts for `ticket_reference.BurnReference` + `BurnTicket` (spec §7.5 / §9).
 * Refuses to burn if the event is `Cancelled` and an unclaimed escrow exists
 * (`RefundPendingError`, EC-L2-16 / EC-L3-17).
 */
export function buildBurnTicketParts(input: {
  eventPolicy: string;
  number: number;
  referenceUtxo: UTxO;
  walletTicketUtxo: UTxO;
  scripts: ResolvedScripts;
  event?: EventDatum;
  eventUtxo?: UTxO;
  hasUnclaimedEscrow?: boolean;
  referenceScriptRef?: OutRef;
  eventPolicyCode?: string;
}): { parts: TxPart[] } {
  if (input.event?.status === "Cancelled" && input.hasUnclaimedEscrow) {
    throw new RefundPendingError(input.eventPolicy, input.number);
  }

  const E = input.eventPolicy;
  const userName = userTokenName(input.number);
  const refName = referenceTokenName(input.number);
  const walletValue = utxoToValue(input.walletTicketUtxo);
  const burnAssets: Record<string, bigint> = {
    [userName]: -1n,
    [refName]: -1n,
  };
  // Every voucher type left in the wallet UTxO burns with the ticket (L2.12).
  for (const [name, q] of Object.entries(voucherAssets(walletValue, E))) {
    burnAssets[name] = -q;
  }

  const parts: TxPart[] = [
    spend.plutus({
      utxo: input.referenceUtxo,
      script: scriptSource(
        input.scripts.ticketReference.code,
        input.referenceScriptRef,
      ),
      redeemer: { data: referenceActionToData({ kind: "BurnReference" }) },
      label: "ticketReference",
    }),
    spend.pubKey({ utxo: input.walletTicketUtxo, label: "walletTicket" }),
    mint.plutus({
      script: policySource(input.eventUtxo, input.eventPolicyCode),
      policyId: E,
      redeemer: { data: mintActionToData({ kind: "BurnTicket" }) },
      assets: burnAssets,
    }),
  ];

  return { parts };
}

/**
 * Build parts for `escrow.Refund` (spec §7.6 / §9, D-2: refund follows the 222
 * token). Spends the escrow UTxO together with either the locked ticket UTxO
 * (`Withdraw`) or the withdrawn ticket UTxO from the holder's wallet.
 */
export function buildClaimRefundParts(input: {
  event: EventDatum;
  eventUtxo: UTxO;
  escrow: EscrowDatum;
  escrowUtxo: UTxO;
  holderAddress: string;
  scripts: ResolvedScripts;
  /** Provide if the 222 is still locked in the tickets script. */
  lockedTicket?: { ticket: TicketDatum; utxo: UTxO };
  /** Provide if the 222 was already withdrawn to the holder's wallet. */
  walletTicketUtxo?: UTxO;
  escrowReferenceScript?: OutRef;
  ticketsReferenceScript?: OutRef;
}): { parts: TxPart[] } {
  if (input.event.status !== "Cancelled") {
    throw new InvalidEventStateError(
      "Escrow refunds are only available when the event is Cancelled.",
    );
  }
  if (!input.lockedTicket && !input.walletTicketUtxo) {
    throw new ValidationError(
      "ClaimRefund requires either lockedTicket or walletTicketUtxo holding the 222 token (D-2).",
    );
  }

  const parts: TxPart[] = [
    spend.plutus({
      utxo: input.escrowUtxo,
      script: scriptSource(input.scripts.escrow.code, input.escrowReferenceScript),
      redeemer: { data: escrowActionToData({ kind: "Refund" }) },
      label: "escrow",
    }),
    referenceInput({ utxo: input.eventUtxo, label: "event" }),
  ];

  if (input.lockedTicket) {
    const { ticket, utxo } = input.lockedTicket;
    parts.push(
      spend.plutus({
        utxo,
        script: scriptSource(
          input.scripts.tickets.code,
          input.ticketsReferenceScript,
        ),
        redeemer: { data: ticketActionToData({ kind: "Withdraw" }) },
        label: "ticket",
      }),
      output({
        address: input.holderAddress,
        value: utxoToValue(utxo),
        label: "withdrawnTicket",
      }),
      guard.pubKey({ keyHash: ticket.owner }),
    );
  } else if (input.walletTicketUtxo) {
    parts.push(
      spend.pubKey({ utxo: input.walletTicketUtxo, label: "walletTicket" }),
    );
  }

  return { parts };
}
