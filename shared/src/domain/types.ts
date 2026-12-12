/** Basis points integer (10_000 = 100%). */
export type Bp = number;

/** Lovelace amount (always bigint per X-14). */
export type Lovelace = bigint;

/** POSIX timestamp in milliseconds. */
export type PosixMs = number;

/** 28-byte hex-encoded policy id (56 lowercase hex chars). */
export type PolicyId = string;

/** Hex-encoded asset name. */
export type AssetName = string;

/** 28-byte hex-encoded verification key hash (56 lowercase hex chars). */
export type VerificationKeyHash = string;

/** Empty policy and name = ADA. MVP only accepts ADA (spec §5). */
export type Currency = {
  policy: PolicyId;
  name: AssetName;
};

/** Open sum type for staff revenue split (spec §5). */
export type Payment = {
  kind: "Percentage";
  bp: Bp;
};

export type StaffMember = {
  pkh: VerificationKeyHash;
  payment: Payment;
  active: boolean;
};

export type StaffMemberInput = {
  pkh: VerificationKeyHash;
  payment: Payment;
};

export type EventStatus = "OnSale" | "Cancelled" | "Distributing";

export type EventDatum = {
  organizer: VerificationKeyHash;
  eventPolicy: PolicyId;
  currency: Currency;
  ticketPrice: Lovelace;
  maxResaleSurcharge: Bp;
  resaleFee: Bp;
  maxTickets: number;
  lotCount: number;
  vouchersPerTicket: number;
  staff: StaffMember[];
  eventDate: PosixMs;
  distributionDate: PosixMs;
  status: EventStatus;
  /** Voucher codes (hex), handed out round-robin (L2.12). */
  vouchers: string[];
};

export type EventAction =
  | { kind: "MarkAbsent"; staffPkh: VerificationKeyHash }
  | { kind: "UpdateVouchers"; vouchers: string[]; amount: number }
  | { kind: "Cancel" }
  | { kind: "Distribute" };

export type LotDatum = {
  eventPolicy: PolicyId;
  first: number;
  last: number;
  sold: number;
};

export type LotAction =
  | { kind: "Buy"; buyer: VerificationKeyHash }
  | { kind: "CloseLot" };

export type EscrowDatum = {
  eventPolicy: PolicyId;
  buyer: VerificationKeyHash;
  number: number;
  amount: Lovelace;
};

export type EscrowAction = { kind: "Release" } | { kind: "Refund" };

export type TicketDatum = {
  eventPolicy: PolicyId;
  number: number;
  owner: VerificationKeyHash;
  organizer: VerificationKeyHash;
  currency: Currency;
  originalPrice: Lovelace;
  maxPrice: Lovelace;
  resaleFee: Bp;
  resaleClose: PosixMs;
  withdrawFrom: PosixMs;
  listed: Lovelace | null;
};

export type TicketAction =
  | { kind: "List"; price: Lovelace }
  | { kind: "Unlist" }
  | { kind: "BuyResale"; buyer: VerificationKeyHash }
  | { kind: "Redeem"; code: string; amount: number }
  | { kind: "Withdraw" };

export type ReferenceAction = { kind: "BurnReference" };

export type MintAction =
  | { kind: "CreateEvent" }
  | { kind: "BurnLot" }
  | { kind: "MintTicket" }
  | { kind: "RedeemVoucher" }
  | { kind: "BurnTicket" };

export type PlatformConfig = {
  platformPkh: VerificationKeyHash;
  feeBp: Bp;
  feeFixed: Lovelace;
  resaleFeeBp: Bp;
  paused: boolean;
};

export type PlatformSettings = {
  config: PlatformConfig;
};

/** Party receiving a ticket or payout (D-12: PKH + optional base address). */
export type Party = {
  pkh: VerificationKeyHash;
  address?: string;
};

export type LotView = LotDatum & {
  remaining: number;
};

export type EventView = EventDatum & {
  lots: LotView[];
  soldCount: number;
  remainingCount: number;
  maxResalePrice: Lovelace;
};

export type StaffView = {
  eventPolicy: PolicyId;
  pkh: VerificationKeyHash;
  active: boolean;
  payment: Payment;
  eventDate: PosixMs;
  distributionDate: PosixMs;
  status: EventStatus;
  soldCount: number;
  estimatedPayout: Lovelace;
};

/** Remaining balance of a single voucher type on a ticket or wallet (L2.12). */
export type VoucherBalance = {
  /** Lowercase hex voucher code (1 to 16 bytes). */
  code: string;
  amount: number;
};

export type TicketView = TicketDatum & {
  /** Per-type voucher balances remaining on the ticket (L2.12). */
  vouchers: VoucherBalance[];
  /** Total remaining vouchers across all types (`sum(vouchers.amount)`). */
  vouchersRemaining: number;
  /** True when datum fields disagree with the authoritative EventDatum (EC-L2-14). */
  suspicious: boolean;
  /** True when the ticket has already been withdrawn from the tickets script. */
  withdrawn: boolean;
};

export type BuyQuote = {
  ticketPrice: Lovelace;
  /** Combined management cost shown to the buyer as a single amount (spec §8). */
  managementCost: Lovelace;
  total: Lovelace;
  breakdown: {
    platformFee: Lovelace;
    ticketMinUtxo: Lovelace;
    referenceMinUtxo: Lovelace;
    feePadding: Lovelace;
  };
};

export type ResaleQuote = {
  resalePrice: Lovelace;
  organizerFee: Lovelace;
  platformFee: Lovelace;
  sellerPayout: Lovelace;
  feePadding: Lovelace;
  total: Lovelace;
};

export type CreateEventInput = {
  organizer: VerificationKeyHash;
  currency?: Currency;
  ticketPrice: Lovelace;
  maxResaleSurcharge: Bp;
  resaleFee: Bp;
  maxTickets: number;
  lotCount?: number;
  vouchersPerTicket: number;
  /**
   * Voucher codes (hex, L2.12). Omitted: none when `vouchersPerTicket == 0`,
   * else `[DEFAULT_VOUCHER_CODE]`.
   */
  vouchers?: string[];
  staff: StaffMemberInput[];
  eventDate: PosixMs;
  distributionDate: PosixMs;
};

/** Unsigned transaction plan returned by every CarrotClient builder. */
export type TxPlan = {
  unsignedTxHex: string;
  txBodyHash: string;
  summary: string;
  requiredSigners: VerificationKeyHash[];
  feeEstimate?: Lovelace;
};

/** Minimal CIP-30 `signData` abstraction for QR generation. */
export type DataSigner = {
  signData(payloadHex: string): Promise<{ signature: string; key: string }>;
};

export type QrCheck =
  | {
      valid: true;
      eventPolicy: PolicyId;
      number: number;
      owner: VerificationKeyHash;
      issuedAt: PosixMs;
    }
  | {
      valid: false;
      reason:
        | "malformed"
        | "expired"
        | "future"
        | "invalid_signature"
        | "not_owner"
        | "ticket_not_found";
    };
