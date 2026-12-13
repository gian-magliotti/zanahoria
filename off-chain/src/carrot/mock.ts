import {
  ADA_CURRENCY,
  DEFAULT_VOUCHER_CODE,
  BP,
  type BuyQuote,
  type CarrotClient,
  type CreateEventInput,
  createEventInputSchema,
  type DataSigner,
  DEFAULT_MAX_LOTS,
  EventNotFoundError,
  type EventView,
  InvalidEventStateError,
  type LotDatum,
  type Lovelace,
  type Party,
  type PlatformConfig,
  PlatformPausedError,
  type PolicyId,
  type QrCheck,
  RefundPendingError,
  type ResaleQuote,
  ResalePriceExceedsCapError,
  SoldOutError,
  type StaffView,
  TicketListedError,
  TicketNotFoundError,
  TicketNotListedError,
  type TicketView,
  ticketVouchers,
  type TxPlan,
  UnauthorizedError,
  ValidationError,
  type VerificationKeyHash,
  type VoucherBalance,
  voucherCodeSchema,
  voucherCodesSchema,
} from "zanahoria-shared/domain";

import {
  base64UrlToUtf8,
  deterministicHex64,
  utf8ToBase64Url,
  utf8ToHex,
} from "./bytes.js";

export type MockCarrotClientOptions = {
  platformConfig?: Partial<PlatformConfig>;
  now?: () => number;
};

export type MockCarrotClient = CarrotClient & {
  /** Update platform settings in-memory (test helper for pause/fees). */
  setPlatformConfig(patch: Partial<PlatformConfig>): void;
};

type StoredEvent = {
  organizer: VerificationKeyHash;
  eventPolicy: PolicyId;
  currency: { policy: string; name: string };
  ticketPrice: Lovelace;
  maxResaleSurcharge: number;
  resaleFee: number;
  maxTickets: number;
  lotCount: number;
  vouchersPerTicket: number;
  vouchers: string[];
  staff: { pkh: VerificationKeyHash; payment: { kind: "Percentage"; bp: number }; active: boolean }[];
  eventDate: number;
  distributionDate: number;
  status: "OnSale" | "Cancelled" | "Distributing";
  lots: LotDatum[];
  closedSold: number;
};

type StoredTicket = TicketView & {
  burned: boolean;
};

type StoredEscrow = {
  eventPolicy: PolicyId;
  buyer: VerificationKeyHash;
  number: number;
  amount: Lovelace;
};

type PendingAction = {
  txBodyHash: string;
  apply: () => void;
};

const DEFAULT_MIN_UTXO = 1_500_000n;
const RELEASE_BATCH_SIZE = 30;

function sha256Hex(input: string): string {
  return deterministicHex64(input);
}

function makePolicyId(seq: number): PolicyId {
  return sha256Hex(`carrot-mock-event-${seq}`).slice(0, 56);
}

function lotRanges(maxTickets: number, lotCount: number): { first: number; last: number }[] {
  const base = Math.floor(maxTickets / lotCount);
  const extra = maxTickets % lotCount;
  const ranges: { first: number; last: number }[] = [];
  let cursor = 1;
  for (let i = 0; i < lotCount; i++) {
    const size = base + (i < extra ? 1 : 0);
    ranges.push({ first: cursor, last: cursor + size - 1 });
    cursor += size;
  }
  return ranges;
}

function calcMaxPrice(ticketPrice: Lovelace, maxResaleSurcharge: number): Lovelace {
  return (ticketPrice * BigInt(BP + maxResaleSurcharge)) / BigInt(BP);
}

function calcPlatformFee(price: Lovelace, config: PlatformConfig): Lovelace {
  return config.feeFixed + (price * BigInt(config.feeBp)) / BigInt(BP);
}

function padToMinUtxo(amount: Lovelace): Lovelace {
  if (amount === 0n || amount >= DEFAULT_MIN_UTXO) return 0n;
  return DEFAULT_MIN_UTXO - amount;
}

/**
 * In-memory implementation of `CarrotClient` enforcing the Carrot protocol
 * business rules from `spec/carrot.md`. Used by L4 until M4 and by contract
 * tests.
 */
export function createMockCarrotClient(
  options: MockCarrotClientOptions = {},
): MockCarrotClient {
  const nowFn = options.now ?? (() => Date.now());
  let config: PlatformConfig = {
    platformPkh: "00".repeat(28),
    feeBp: 400,
    feeFixed: 0n,
    resaleFeeBp: 300,
    paused: false,
    ...options.platformConfig,
  };

  let seq = 0;
  const events = new Map<PolicyId, StoredEvent>();
  const tickets = new Map<string, StoredTicket>();
  const escrows = new Map<string, StoredEscrow>();
  const pending = new Map<string, PendingAction>();

  const ticketKey = (eventPolicy: PolicyId, number: number) => `${eventPolicy}:${number}`;

  function scheduleTx(
    summary: string,
    requiredSigners: VerificationKeyHash[],
    apply: () => void,
  ): TxPlan {
    seq += 1;
    const txBodyHash = sha256Hex(`mock-tx-${seq}-${summary}`);
    const unsignedTxHex = utf8ToHex(JSON.stringify({ txBodyHash, summary }));
    pending.set(unsignedTxHex, { txBodyHash, apply });
    return {
      unsignedTxHex,
      txBodyHash,
      summary,
      requiredSigners,
      feeEstimate: 200_000n,
    };
  }

  function requireEvent(eventPolicy: PolicyId): StoredEvent {
    const ev = events.get(eventPolicy);
    if (!ev) throw new EventNotFoundError(eventPolicy);
    return ev;
  }

  function requireTicket(eventPolicy: PolicyId, number: number): StoredTicket {
    const ticket = tickets.get(ticketKey(eventPolicy, number));
    if (!ticket || ticket.burned) throw new TicketNotFoundError(eventPolicy, number);
    return ticket;
  }

  function toEventView(ev: StoredEvent): EventView {
    const lots = ev.lots.map((l) => ({
      ...l,
      remaining: l.last - l.first + 1 - l.sold,
    }));
    const soldCount = ev.closedSold + lots.reduce((acc, l) => acc + l.sold, 0);
    const remainingCount = lots.reduce((acc, l) => acc + l.remaining, 0);
    return {
      organizer: ev.organizer,
      eventPolicy: ev.eventPolicy,
      currency: { ...ev.currency },
      ticketPrice: ev.ticketPrice,
      maxResaleSurcharge: ev.maxResaleSurcharge,
      resaleFee: ev.resaleFee,
      maxTickets: ev.maxTickets,
      lotCount: ev.lotCount,
      vouchersPerTicket: ev.vouchersPerTicket,
      vouchers: [...ev.vouchers],
      staff: ev.staff.map((s) => ({ ...s, payment: { ...s.payment } })),
      eventDate: ev.eventDate,
      distributionDate: ev.distributionDate,
      status: ev.status,
      lots,
      soldCount,
      remainingCount,
      maxResalePrice: calcMaxPrice(ev.ticketPrice, ev.maxResaleSurcharge),
    };
  }

  function cloneTicketView(t: StoredTicket): TicketView {
    const { burned: _b, ...rest } = t;
    return {
      ...rest,
      currency: { ...rest.currency },
      vouchers: rest.vouchers.map((v) => ({ ...v })),
    };
  }

  return {
    setPlatformConfig(patch: Partial<PlatformConfig>): void {
      config = { ...config, ...patch };
    },

    async getPlatformConfig(): Promise<PlatformConfig> {
      return { ...config };
    },

    async listEvents(): Promise<EventView[]> {
      return Array.from(events.values()).map(toEventView);
    },

    async getEvent(eventPolicy: PolicyId): Promise<EventView | null> {
      const ev = events.get(eventPolicy);
      return ev ? toEventView(ev) : null;
    },

    async getStaffView(
      eventPolicy: PolicyId,
      pkh: VerificationKeyHash,
    ): Promise<StaffView | null> {
      const ev = events.get(eventPolicy);
      if (!ev) return null;
      const member = ev.staff.find((s) => s.pkh === pkh);
      if (!member) return null;
      const view = toEventView(ev);
      const totalEscrow = BigInt(view.soldCount) * ev.ticketPrice;
      const estimatedPayout = member.active
        ? (totalEscrow * BigInt(member.payment.bp)) / BigInt(BP)
        : 0n;
      return {
        eventPolicy,
        pkh: member.pkh,
        active: member.active,
        payment: { ...member.payment },
        eventDate: ev.eventDate,
        distributionDate: ev.distributionDate,
        status: ev.status,
        soldCount: view.soldCount,
        estimatedPayout,
      };
    },

    async getTicketsByOwner(pkh: VerificationKeyHash): Promise<TicketView[]> {
      return Array.from(tickets.values())
        .filter((t) => !t.burned && t.owner === pkh)
        .map(cloneTicketView);
    },

    async getTicket(eventPolicy: PolicyId, number: number): Promise<TicketView | null> {
      const t = tickets.get(ticketKey(eventPolicy, number));
      if (!t || t.burned) return null;
      return cloneTicketView(t);
    },

    async getListedTickets(eventPolicy?: PolicyId): Promise<TicketView[]> {
      return Array.from(tickets.values())
        .filter(
          (t) =>
            !t.burned &&
            !t.withdrawn &&
            !t.suspicious &&
            t.listed !== null &&
            (eventPolicy === undefined || t.eventPolicy === eventPolicy),
        )
        .map(cloneTicketView);
    },

    async quoteBuy(eventPolicy: PolicyId): Promise<BuyQuote> {
      const ev = requireEvent(eventPolicy);
      const platformFee = calcPlatformFee(ev.ticketPrice, config);
      const feePadding = padToMinUtxo(platformFee);
      const ticketMinUtxo = DEFAULT_MIN_UTXO;
      const referenceMinUtxo = DEFAULT_MIN_UTXO;
      const managementCost = platformFee + feePadding + ticketMinUtxo + referenceMinUtxo;
      return {
        ticketPrice: ev.ticketPrice,
        managementCost,
        total: ev.ticketPrice + managementCost,
        breakdown: {
          platformFee,
          ticketMinUtxo,
          referenceMinUtxo,
          feePadding,
        },
      };
    },

    async quoteResale(eventPolicy: PolicyId, number: number): Promise<ResaleQuote> {
      const ticket = requireTicket(eventPolicy, number);
      if (ticket.listed === null) throw new TicketNotListedError(eventPolicy, number);
      const resalePrice = ticket.listed;
      const organizerFee = (ticket.originalPrice * BigInt(ticket.resaleFee)) / BigInt(BP);
      const platformFee = (ticket.originalPrice * BigInt(config.resaleFeeBp)) / BigInt(BP);
      const feePadding = padToMinUtxo(organizerFee) + padToMinUtxo(platformFee);
      return {
        resalePrice,
        organizerFee,
        platformFee,
        sellerPayout: resalePrice,
        feePadding,
        total: resalePrice + organizerFee + platformFee + feePadding,
      };
    },

    async createEvent(input: CreateEventInput): Promise<TxPlan & { eventPolicy: PolicyId }> {
      const parsed = createEventInputSchema.safeParse(input);
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues.map((i) => i.message).join("; "));
      }
      const data = parsed.data;
      if (nowFn() >= data.eventDate) {
        throw new ValidationError("eventDate must be in the future (before(event_date))");
      }

      const lotCount = data.lotCount ?? Math.min(DEFAULT_MAX_LOTS, data.maxTickets);
      seq += 1;
      const eventPolicy = makePolicyId(seq);
      const lots: LotDatum[] = lotRanges(data.maxTickets, lotCount).map((r) => ({
        eventPolicy,
        first: r.first,
        last: r.last,
        sold: 0,
      }));

      const plan = scheduleTx(`CreateEvent ${eventPolicy}`, [data.organizer], () => {
        events.set(eventPolicy, {
          organizer: data.organizer,
          eventPolicy,
          currency: data.currency ?? ADA_CURRENCY,
          ticketPrice: data.ticketPrice,
          maxResaleSurcharge: data.maxResaleSurcharge,
          resaleFee: data.resaleFee,
          maxTickets: data.maxTickets,
          lotCount,
          vouchersPerTicket: data.vouchersPerTicket,
          vouchers: data.vouchers ?? (data.vouchersPerTicket === 0 ? [] : [DEFAULT_VOUCHER_CODE]),
          staff: data.staff.map((s) => ({
            pkh: s.pkh,
            payment: { ...s.payment },
            active: true,
          })),
          eventDate: data.eventDate,
          distributionDate: data.distributionDate,
          status: "OnSale",
          lots,
          closedSold: 0,
        });
      });

      return { ...plan, eventPolicy };
    },

    async buyTicket(
      eventPolicy: PolicyId,
      buyer: Party,
    ): Promise<TxPlan & { number: number }> {
      if (config.paused) throw new PlatformPausedError();
      const ev = requireEvent(eventPolicy);
      if (ev.status !== "OnSale") {
        throw new InvalidEventStateError(`Event ${eventPolicy} is ${ev.status}, not OnSale.`);
      }
      const availableLot = ev.lots.find((l) => l.sold < l.last - l.first + 1);
      if (!availableLot) throw new SoldOutError(eventPolicy);

      const number = availableLot.first + availableLot.sold;
      const plan = scheduleTx(`Buy ticket #${number} (${eventPolicy})`, [], () => {
        availableLot.sold += 1;
        const assigned: VoucherBalance[] = Array.from(
          ticketVouchers(ev.vouchers, ev.vouchersPerTicket, number).entries(),
        )
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([code, qty]) => ({ code, amount: Number(qty) }));
        const vouchersRemaining = assigned.reduce((sum, v) => sum + v.amount, 0);
        tickets.set(ticketKey(eventPolicy, number), {
          eventPolicy,
          number,
          owner: buyer.pkh,
          organizer: ev.organizer,
          currency: { ...ev.currency },
          originalPrice: ev.ticketPrice,
          maxPrice: calcMaxPrice(ev.ticketPrice, ev.maxResaleSurcharge),
          resaleFee: ev.resaleFee,
          resaleClose: ev.eventDate,
          withdrawFrom: ev.distributionDate,
          listed: null,
          vouchers: assigned,
          vouchersRemaining,
          suspicious: false,
          withdrawn: false,
          burned: false,
        });
        escrows.set(ticketKey(eventPolicy, number), {
          eventPolicy,
          buyer: buyer.pkh,
          number,
          amount: ev.ticketPrice,
        });
      });

      return { ...plan, number };
    },

    async markAbsent(
      eventPolicy: PolicyId,
      staffPkh: VerificationKeyHash,
    ): Promise<TxPlan> {
      const ev = requireEvent(eventPolicy);
      if (ev.status !== "OnSale") {
        throw new InvalidEventStateError(`Cannot markAbsent when event is ${ev.status}.`);
      }
      if (nowFn() >= ev.distributionDate) {
        throw new InvalidEventStateError("Cannot markAbsent at or after distributionDate.");
      }
      const member = ev.staff.find((s) => s.pkh === staffPkh && s.active);
      if (!member) {
        throw new ValidationError(`Active staff member ${staffPkh} not found.`);
      }
      return scheduleTx(`MarkAbsent ${staffPkh} (${eventPolicy})`, [ev.organizer], () => {
        member.active = false;
      });
    },

    async updateVouchers(
      eventPolicy: PolicyId,
      vouchers: string[],
      amount: number,
    ): Promise<TxPlan> {
      const ev = requireEvent(eventPolicy);
      if (ev.status !== "OnSale") {
        throw new InvalidEventStateError(`Cannot updateVouchers when event is ${ev.status}.`);
      }
      if (!Number.isInteger(amount) || amount < 0) {
        throw new ValidationError("vouchersPerTicket amount must be an integer >= 0.");
      }
      if (!voucherCodesSchema.safeParse(vouchers).success) {
        throw new ValidationError("vouchers must be at most 10 codes of 1 to 16 bytes (hex).");
      }
      if ((vouchers.length === 0) !== (amount === 0)) {
        throw new ValidationError("vouchers must be empty if and only if amount is 0.");
      }
      const nextCodes = [...vouchers];
      return scheduleTx(
        `UpdateVouchers (${amount}, ${nextCodes.length} code(s)) (${eventPolicy})`,
        [ev.organizer],
        () => {
          ev.vouchers = nextCodes;
          ev.vouchersPerTicket = amount;
        },
      );
    },

    async cancelEvent(eventPolicy: PolicyId): Promise<TxPlan> {
      const ev = requireEvent(eventPolicy);
      if (ev.status !== "OnSale") {
        throw new InvalidEventStateError(`Cannot cancel event in status ${ev.status}.`);
      }
      if (nowFn() >= ev.eventDate) {
        throw new InvalidEventStateError("Cannot cancel event at or after eventDate (D-6).");
      }
      return scheduleTx(`Cancel ${eventPolicy}`, [ev.organizer], () => {
        ev.status = "Cancelled";
      });
    },

    async distribute(eventPolicy: PolicyId): Promise<TxPlan> {
      const ev = requireEvent(eventPolicy);
      if (ev.status !== "OnSale") {
        throw new InvalidEventStateError(`Cannot distribute event in status ${ev.status}.`);
      }
      if (nowFn() < ev.distributionDate) {
        throw new InvalidEventStateError("Cannot distribute before distributionDate.");
      }
      return scheduleTx(`Distribute ${eventPolicy}`, [], () => {
        ev.status = "Distributing";
      });
    },

    async releaseNextBatch(eventPolicy: PolicyId): Promise<TxPlan | null> {
      const ev = requireEvent(eventPolicy);
      if (ev.status !== "Distributing") {
        throw new InvalidEventStateError(`Event ${eventPolicy} is not Distributing.`);
      }
      const batch = Array.from(escrows.entries())
        .filter(([, e]) => e.eventPolicy === eventPolicy)
        .slice(0, RELEASE_BATCH_SIZE);
      if (batch.length === 0) return null;

      return scheduleTx(`Release ${batch.length} escrow(s) (${eventPolicy})`, [], () => {
        for (const [k] of batch) escrows.delete(k);
      });
    },

    async closeLots(eventPolicy: PolicyId): Promise<TxPlan> {
      const ev = requireEvent(eventPolicy);
      const closable = ev.lots.filter(
        (l) =>
          l.sold === l.last - l.first + 1 ||
          nowFn() >= ev.eventDate ||
          ev.status === "Cancelled",
      );
      if (closable.length === 0) {
        throw new InvalidEventStateError("No lots are eligible to be closed yet.");
      }
      return scheduleTx(`CloseLots (${closable.length}) (${eventPolicy})`, [ev.organizer], () => {
        for (const l of closable) ev.closedSold += l.sold;
        ev.lots = ev.lots.filter((l) => !closable.includes(l));
      });
    },

    async listTicket(
      eventPolicy: PolicyId,
      number: number,
      price: Lovelace,
    ): Promise<TxPlan> {
      if (config.paused) throw new PlatformPausedError();
      const ticket = requireTicket(eventPolicy, number);
      if (ticket.withdrawn) {
        throw new InvalidEventStateError("Ticket has already been withdrawn.");
      }
      if (price < 0n) throw new ValidationError("Resale price must be >= 0.");
      if (price > ticket.maxPrice) {
        throw new ResalePriceExceedsCapError(price, ticket.maxPrice);
      }
      if (nowFn() >= ticket.resaleClose) {
        throw new InvalidEventStateError("Resale window has closed.");
      }
      return scheduleTx(`List ticket #${number} for ${price}`, [ticket.owner], () => {
        ticket.listed = price;
      });
    },

    async unlistTicket(eventPolicy: PolicyId, number: number): Promise<TxPlan> {
      // Invariant 6: Unlist never reads Settings (works even while paused).
      const ticket = requireTicket(eventPolicy, number);
      if (ticket.listed === null) throw new TicketNotListedError(eventPolicy, number);
      return scheduleTx(`Unlist ticket #${number}`, [ticket.owner], () => {
        ticket.listed = null;
      });
    },

    async buyResale(
      eventPolicy: PolicyId,
      number: number,
      buyer: Party,
    ): Promise<TxPlan> {
      if (config.paused) throw new PlatformPausedError();
      const ev = requireEvent(eventPolicy);
      if (ev.status !== "OnSale") {
        throw new InvalidEventStateError(`Event ${eventPolicy} is ${ev.status}, not OnSale.`);
      }
      const ticket = requireTicket(eventPolicy, number);
      if (ticket.listed === null) throw new TicketNotListedError(eventPolicy, number);
      if (nowFn() >= ticket.resaleClose) {
        throw new InvalidEventStateError("Resale window has closed.");
      }
      return scheduleTx(`BuyResale ticket #${number}`, [], () => {
        ticket.owner = buyer.pkh;
        ticket.listed = null;
      });
    },

    async buildRedeem(
      eventPolicy: PolicyId,
      number: number,
      amount: number,
      staffPkh: VerificationKeyHash,
      code?: string,
    ): Promise<TxPlan> {
      // Invariant 6: Redeem never reads Settings.
      if (!Number.isInteger(amount) || amount <= 0) {
        throw new ValidationError("Redeem amount must be a positive integer.");
      }
      const ev = requireEvent(eventPolicy);
      const ticket = requireTicket(eventPolicy, number);
      if (ticket.withdrawn) {
        throw new InvalidEventStateError("Withdrawn ticket cannot redeem vouchers.");
      }
      if (ticket.listed !== null) throw new TicketListedError(eventPolicy, number);
      if (ev.status !== "OnSale") {
        throw new InvalidEventStateError(`Cannot redeem when event is ${ev.status}.`);
      }
      if (nowFn() >= ev.distributionDate) {
        throw new InvalidEventStateError("Cannot redeem at or after distributionDate.");
      }
      const staff = ev.staff.find((s) => s.pkh === staffPkh && s.active);
      if (!staff) {
        throw new UnauthorizedError(`Staff ${staffPkh} is not active for event ${eventPolicy}.`);
      }
      if (staffPkh === ticket.owner) {
        throw new UnauthorizedError("Staff member cannot co-sign their own ticket (D-7).");
      }

      let targetCode: string;
      if (code !== undefined) {
        if (!voucherCodeSchema.safeParse(code).success) {
          throw new ValidationError("Invalid voucher code (expected 1 to 16 bytes lowercase hex).");
        }
        targetCode = code;
      } else if (ticket.vouchers.length === 1) {
        targetCode = ticket.vouchers[0]!.code;
      } else if (ticket.vouchers.length === 0) {
        throw new ValidationError("Ticket has no vouchers remaining.");
      } else {
        throw new ValidationError(
          "Ticket holds multiple voucher types; specify the voucher code to redeem.",
        );
      }

      const entry = ticket.vouchers.find((v) => v.code === targetCode);
      const held = entry?.amount ?? 0;
      if (amount > held) {
        throw new ValidationError(
          `Requested ${amount} voucher(s) of type ${targetCode} but only ${held} remain.`,
        );
      }

      return scheduleTx(
        `Redeem ${amount} voucher(s) (${targetCode}) on ticket #${number}`,
        [ticket.owner, staffPkh],
        () => {
          ticket.vouchers = ticket.vouchers
            .map((v) => (v.code === targetCode ? { ...v, amount: v.amount - amount } : v))
            .filter((v) => v.amount > 0);
          ticket.vouchersRemaining = ticket.vouchers.reduce((sum, v) => sum + v.amount, 0);
        },
      );
    },

    async withdrawTicket(eventPolicy: PolicyId, number: number): Promise<TxPlan> {
      const ev = requireEvent(eventPolicy);
      const ticket = requireTicket(eventPolicy, number);
      if (ticket.withdrawn) {
        throw new InvalidEventStateError("Ticket is already withdrawn.");
      }
      if (ev.status !== "Cancelled" && nowFn() < ticket.withdrawFrom) {
        throw new InvalidEventStateError(
          "Ticket can only be withdrawn after withdrawFrom or if event is Cancelled.",
        );
      }
      return scheduleTx(`Withdraw ticket #${number}`, [ticket.owner], () => {
        ticket.withdrawn = true;
        ticket.listed = null;
      });
    },

    async burnTicket(eventPolicy: PolicyId, number: number): Promise<TxPlan> {
      const ev = requireEvent(eventPolicy);
      const ticket = requireTicket(eventPolicy, number);
      if (!ticket.withdrawn) {
        throw new InvalidEventStateError("Withdraw the ticket before burning it.");
      }
      if (ev.status === "Cancelled" && escrows.has(ticketKey(eventPolicy, number))) {
        throw new RefundPendingError(eventPolicy, number);
      }
      return scheduleTx(`Burn ticket #${number}`, [ticket.owner], () => {
        ticket.burned = true;
      });
    },

    async claimRefund(eventPolicy: PolicyId, number: number): Promise<TxPlan> {
      const ev = requireEvent(eventPolicy);
      if (ev.status !== "Cancelled") {
        throw new InvalidEventStateError("Refunds are only available for Cancelled events.");
      }
      const ticket = requireTicket(eventPolicy, number);
      const key = ticketKey(eventPolicy, number);
      if (!escrows.has(key)) {
        throw new InvalidEventStateError(`Escrow for ticket #${number} was already claimed.`);
      }
      return scheduleTx(`ClaimRefund ticket #${number}`, [ticket.owner], () => {
        escrows.delete(key);
        ticket.withdrawn = true;
        ticket.listed = null;
      });
    },

    async submit(signedTxHex: string): Promise<string> {
      const action = pending.get(signedTxHex);
      if (!action) {
        throw new ValidationError("Unknown or already submitted mock transaction.");
      }
      pending.delete(signedTxHex);
      action.apply();
      return action.txBodyHash;
    },

    async createTicketQr(
      signer: DataSigner,
      eventPolicy: PolicyId,
      number: number,
    ): Promise<string> {
      const payload = { v: 1, e: eventPolicy, n: number, ts: nowFn() };
      const payloadHex = utf8ToHex(JSON.stringify(payload));
      const { signature, key } = await signer.signData(payloadHex);
      return utf8ToBase64Url(JSON.stringify({ payload, signature, key }));
    },

    async verifyTicketQr(
      encoded: string,
      opts: { now: number; maxAgeMs: number; skewMs: number },
    ): Promise<QrCheck> {
      try {
        const decoded = JSON.parse(base64UrlToUtf8(encoded)) as {
          payload?: { v?: number; e?: string; n?: number; ts?: number };
          signature?: string;
          key?: string;
        };
        const p = decoded.payload;
        if (
          !p ||
          p.v !== 1 ||
          typeof p.e !== "string" ||
          typeof p.n !== "number" ||
          typeof p.ts !== "number" ||
          typeof decoded.signature !== "string" ||
          typeof decoded.key !== "string"
        ) {
          return { valid: false, reason: "malformed" };
        }
        if (p.ts + opts.maxAgeMs < opts.now) return { valid: false, reason: "expired" };
        if (p.ts - opts.skewMs > opts.now) return { valid: false, reason: "future" };

        const ticket = tickets.get(ticketKey(p.e, p.n));
        if (!ticket || ticket.burned) return { valid: false, reason: "ticket_not_found" };
        if (decoded.key !== ticket.owner) return { valid: false, reason: "not_owner" };

        return {
          valid: true,
          eventPolicy: p.e,
          number: p.n,
          owner: ticket.owner,
          issuedAt: p.ts,
        };
      } catch {
        return { valid: false, reason: "malformed" };
      }
    },
  };
}
