import type { IFetcher, UTxO } from "@meshsdk/core";
import {
  EVENT_TOKEN_NAME,
  type EventDatum,
  type EventView,
  LOT_TOKEN_NAME,
  type LotDatum,
  type PolicyId,
  type StaffView,
  type TicketDatum,
  type TicketView,
  type VerificationKeyHash,
  type VoucherBalance,
  voucherCodeOf,
} from "zanahoria-shared/domain";

import { decodeEventDatum, decodeLotDatum, decodeTicketDatum } from "./codec.js";
import {
  maxPrice,
  parseReferenceTokenNumber,
  releaseShares,
  userTokenName,
} from "./formulas.js";
import { type RetryOptions, withRetry } from "./provider.js";

export type QueryAddresses = {
  eventAddress: string;
  lotAddress: string;
  ticketsAddress: string;
  /** CIP-68 reference NFT script address (`100(n)`). Keeps `soldCount` accurate after lots are closed. */
  ticketReferenceAddress?: string;
};

function assetQuantity(utxo: UTxO, unit: string): bigint {
  let total = 0n;
  for (const a of utxo.output.amount) {
    if (a.unit === unit) total += BigInt(a.quantity);
  }
  return total;
}

/**
 * Read per-type voucher balances of policy `E` from one or more UTxOs
 * (L2.12: works both for a ticket UTxO in the contract and for withdrawn
 * vouchers sitting across a user's wallet UTxOs).
 */
export function readVouchersFromUtxos(
  utxos: readonly UTxO[],
  eventPolicy: PolicyId,
): VoucherBalance[] {
  const totals = new Map<string, bigint>();
  for (const utxo of utxos) {
    for (const a of utxo.output.amount) {
      if (!a.unit.startsWith(eventPolicy)) continue;
      const code = voucherCodeOf(a.unit.slice(eventPolicy.length));
      if (code === null) continue;
      const qty = BigInt(a.quantity);
      if (qty > 0n) totals.set(code, (totals.get(code) ?? 0n) + qty);
    }
  }
  return Array.from(totals.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([code, qty]) => ({ code, amount: Number(qty) }));
}

/**
 * Returns true if a ticket's datum disagrees with its authoritative
 * `EventDatum` (e.g. a post-event re-deposit with a forged datum, EC-L2-14).
 */
export function isTicketSuspicious(
  ticket: TicketDatum,
  event: EventDatum | undefined,
): boolean {
  if (!event) return true;
  const expectedMax = maxPrice(event.ticketPrice, event.maxResaleSurcharge);
  return (
    ticket.organizer !== event.organizer ||
    ticket.currency.policy !== event.currency.policy ||
    ticket.currency.name !== event.currency.name ||
    ticket.originalPrice !== event.ticketPrice ||
    ticket.maxPrice !== expectedMax ||
    ticket.resaleFee !== event.resaleFee ||
    ticket.resaleClose !== event.eventDate ||
    ticket.withdrawFrom !== event.distributionDate
  );
}

function parseEventUtxos(utxos: UTxO[]): Map<PolicyId, EventDatum> {
  const map = new Map<PolicyId, EventDatum>();
  for (const utxo of utxos) {
    const cbor = utxo.output.plutusData;
    if (!cbor) continue;
    let datum: EventDatum;
    try {
      datum = decodeEventDatum(cbor);
    } catch {
      // Garbage UTxO with invalid datum (X-13)
      continue;
    }
    const authUnit = datum.eventPolicy + EVENT_TOKEN_NAME;
    if (assetQuantity(utxo, authUnit) !== 1n) continue;
    map.set(datum.eventPolicy, datum);
  }
  return map;
}

function parseLotUtxos(utxos: UTxO[]): Map<PolicyId, LotDatum[]> {
  const grouped = new Map<PolicyId, LotDatum[]>();
  for (const utxo of utxos) {
    const cbor = utxo.output.plutusData;
    if (!cbor) continue;
    let datum: LotDatum;
    try {
      datum = decodeLotDatum(cbor);
    } catch {
      continue;
    }
    const authUnit = datum.eventPolicy + LOT_TOKEN_NAME;
    if (assetQuantity(utxo, authUnit) !== 1n) continue;
    const list = grouped.get(datum.eventPolicy) ?? [];
    list.push(datum);
    grouped.set(datum.eventPolicy, list);
  }
  for (const list of grouped.values()) {
    list.sort((a, b) => a.first - b.first);
  }
  return grouped;
}

function parseReferenceTicketNumbers(utxos: UTxO[]): Map<PolicyId, Set<number>> {
  const grouped = new Map<PolicyId, Set<number>>();
  for (const utxo of utxos) {
    for (const a of utxo.output.amount) {
      if (a.unit === "lovelace" || a.unit.length <= 56) continue;
      if (BigInt(a.quantity) !== 1n) continue;
      const policy = a.unit.slice(0, 56);
      const assetNameHex = a.unit.slice(56);
      const num = parseReferenceTokenNumber(assetNameHex);
      if (num === null) continue;
      let set = grouped.get(policy);
      if (!set) {
        set = new Set<number>();
        grouped.set(policy, set);
      }
      set.add(num);
    }
  }
  return grouped;
}

function toEventView(
  ev: EventDatum,
  lots: LotDatum[],
  refTicketNumbers?: ReadonlySet<number>,
): EventView {
  const lotViews = lots.map((l) => ({
    ...l,
    remaining: Math.max(0, l.last - l.first + 1 - l.sold),
  }));
  const openSold = lotViews.reduce((acc, l) => acc + l.sold, 0);
  // Tickets minted in lots that have since been closed still have their
  // authentic CIP-68 `100(n)` reference token locked at `ticketReferenceAddress`.
  let closedSold = 0;
  if (refTicketNumbers) {
    for (const n of refTicketNumbers) {
      if (n < 1 || n > ev.maxTickets) continue;
      const inOpenLot = lots.some((l) => n >= l.first && n <= l.last);
      if (!inOpenLot) closedSold += 1;
    }
  }
  const soldCount = openSold + closedSold;
  const remainingCount = lotViews.reduce((acc, l) => acc + l.remaining, 0);
  return {
    ...ev,
    lots: lotViews,
    soldCount,
    remainingCount,
    maxResalePrice: maxPrice(ev.ticketPrice, ev.maxResaleSurcharge),
  };
}

/** List all authentic on-chain events with their lots and `soldCount`. */
export async function listEvents(
  fetcher: IFetcher,
  addresses: QueryAddresses,
  retry?: RetryOptions,
): Promise<EventView[]> {
  const [eventUtxos, lotUtxos, refUtxos] = await Promise.all([
    withRetry(() => fetcher.fetchAddressUTxOs(addresses.eventAddress), retry),
    withRetry(() => fetcher.fetchAddressUTxOs(addresses.lotAddress), retry),
    addresses.ticketReferenceAddress
      ? withRetry(
          () => fetcher.fetchAddressUTxOs(addresses.ticketReferenceAddress!),
          retry,
        )
      : Promise.resolve<UTxO[]>([]),
  ]);
  const events = parseEventUtxos(eventUtxos);
  const lotsByEvent = parseLotUtxos(lotUtxos);
  const refsByEvent = parseReferenceTicketNumbers(refUtxos);
  const views: EventView[] = [];
  for (const [policy, ev] of events.entries()) {
    views.push(
      toEventView(ev, lotsByEvent.get(policy) ?? [], refsByEvent.get(policy)),
    );
  }
  return views;
}

/** Fetch a single `EventView` by `eventPolicy`, or null if not found. */
export async function getEvent(
  fetcher: IFetcher,
  addresses: QueryAddresses,
  eventPolicy: PolicyId,
  retry?: RetryOptions,
): Promise<EventView | null> {
  const events = await listEvents(fetcher, addresses, retry);
  return events.find((e) => e.eventPolicy === eventPolicy) ?? null;
}

/** Build `StaffView` for a staff member on an event, or null if not found. */
export async function getStaffView(
  fetcher: IFetcher,
  addresses: QueryAddresses,
  eventPolicy: PolicyId,
  pkh: VerificationKeyHash,
  retry?: RetryOptions,
): Promise<StaffView | null> {
  const ev = await getEvent(fetcher, addresses, eventPolicy, retry);
  if (!ev) return null;
  const member = ev.staff.find((s) => s.pkh === pkh);
  if (!member) return null;
  const totalEscrow = BigInt(ev.soldCount) * ev.ticketPrice;
  const shares = releaseShares(totalEscrow, ev.staff, ev.organizer);
  const share = shares.staffShares.find((s) => s.pkh === pkh)?.amount ?? 0n;
  return {
    eventPolicy,
    pkh: member.pkh,
    active: member.active,
    payment: member.payment,
    eventDate: ev.eventDate,
    distributionDate: ev.distributionDate,
    status: ev.status,
    soldCount: ev.soldCount,
    estimatedPayout: share,
  };
}

/** List all authentic tickets currently locked at `ticketsAddress`. */
export async function listTickets(
  fetcher: IFetcher,
  addresses: QueryAddresses,
  retry?: RetryOptions,
): Promise<TicketView[]> {
  const [eventUtxos, ticketUtxos] = await Promise.all([
    withRetry(() => fetcher.fetchAddressUTxOs(addresses.eventAddress), retry),
    withRetry(() => fetcher.fetchAddressUTxOs(addresses.ticketsAddress), retry),
  ]);
  const events = parseEventUtxos(eventUtxos);
  const results: TicketView[] = [];

  for (const utxo of ticketUtxos) {
    const cbor = utxo.output.plutusData;
    if (!cbor) continue;
    let datum: TicketDatum;
    try {
      datum = decodeTicketDatum(cbor);
    } catch {
      // Garbage UTxO (X-13)
      continue;
    }
    const ticketUnit = datum.eventPolicy + userTokenName(datum.number);
    if (assetQuantity(utxo, ticketUnit) !== 1n) continue;

    const vouchers = readVouchersFromUtxos([utxo], datum.eventPolicy);
    const vouchersRemaining = vouchers.reduce((sum, v) => sum + v.amount, 0);
    const suspicious = isTicketSuspicious(datum, events.get(datum.eventPolicy));

    results.push({
      ...datum,
      vouchers,
      vouchersRemaining,
      suspicious,
      withdrawn: false,
    });
  }

  return results;
}

/** List all tickets at `ticketsAddress` owned by `pkh`. */
export async function getTicketsByOwner(
  fetcher: IFetcher,
  addresses: QueryAddresses,
  pkh: VerificationKeyHash,
  retry?: RetryOptions,
): Promise<TicketView[]> {
  const all = await listTickets(fetcher, addresses, retry);
  return all.filter((t) => t.owner === pkh);
}

/** Fetch a single ticket by `(eventPolicy, number)`, or null if not found. */
export async function getTicket(
  fetcher: IFetcher,
  addresses: QueryAddresses,
  eventPolicy: PolicyId,
  number: number,
  retry?: RetryOptions,
): Promise<TicketView | null> {
  const all = await listTickets(fetcher, addresses, retry);
  return (
    all.find((t) => t.eventPolicy === eventPolicy && t.number === number) ?? null
  );
}

/**
 * List all non-suspicious tickets currently listed for resale
 * (EC-L2-14 / EC-L3-20: suspicious tickets are excluded from resale).
 */
export async function getListedTickets(
  fetcher: IFetcher,
  addresses: QueryAddresses,
  eventPolicy?: PolicyId,
  retry?: RetryOptions,
): Promise<TicketView[]> {
  const all = await listTickets(fetcher, addresses, retry);
  return all.filter(
    (t) =>
      t.listed !== null &&
      !t.suspicious &&
      (eventPolicy === undefined || t.eventPolicy === eventPolicy),
  );
}
