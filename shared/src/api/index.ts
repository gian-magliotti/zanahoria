// HTTP contract between backend/ and web/ (owned by L4).
// Rule: every endpoint declares a request schema from here, and amounts travel
// as decimal strings (bigint is not JSON, EC-L4-15).
import { z } from "zod";

export const hex = z.string().regex(/^[0-9a-fA-F]*$/, "must be hex").transform((s) => s.toLowerCase());
export const pkh = z.string().regex(/^[0-9a-f]{56}$/, "must be a 28-byte hex key hash");
export const policy = z.string().regex(/^[0-9a-f]{56}$/, "must be a 28-byte hex policy id");
export const lovelace = z.string().regex(/^\d+$/, "must be an integer amount in lovelace");
export const txHash = z.string().regex(/^[0-9a-f]{64}$/, "must be a 32-byte hex tx hash");
export const ticketNumber = z.coerce.number().int().min(1);
export const empty = z.object({}).strict();

// ---------- params ----------
export const eventParams = z.object({ policy });
export const eventStaffParams = z.object({ policy, pkh });
export const ticketParams = z.object({ policy, number: ticketNumber });
export const redemptionParams = z.object({ id: z.string().uuid() });

// ---------- health ----------
export const echoRequest = z.object({ message: z.string().min(1).max(200) }).strict();
export type EchoRequest = z.infer<typeof echoRequest>;

// ---------- auth ----------
/** CIP-30 addresses come as hex bytes; bech32 is accepted too. */
export const walletAddress = z.string().min(10).max(300);

export const nonceRequest = z.object({ address: walletAddress }).strict();
export type NonceRequest = z.infer<typeof nonceRequest>;
export const nonceResponse = z.object({ nonce: z.string(), message: z.string(), expiresAt: z.string() });
export type NonceResponse = z.infer<typeof nonceResponse>;

export const verifyRequest = z
  .object({
    address: walletAddress,
    nonce: z.string().min(16).max(128),
    signature: hex.pipe(z.string().min(2)),
    key: hex.pipe(z.string().min(2)),
    loginType: z.enum(["extension", "social"]).default("extension"),
    email: z.string().email().optional(),
  })
  .strict();
export type VerifyRequest = z.input<typeof verifyRequest>;

/** Only available while the chain is the in-memory mock (never in production). */
export const devLoginRequest = z.object({ pkh, displayName: z.string().min(1).max(60).optional() }).strict();
export type DevLoginRequest = z.infer<typeof devLoginRequest>;

export const userDto = z.object({
  id: z.string(),
  email: z.string().nullable(),
  displayName: z.string().nullable(),
  walletAddress: z.string(),
  walletPkh: pkh,
  loginType: z.enum(["extension", "social", "dev"]),
});
export type UserDto = z.infer<typeof userDto>;

export const updateMeRequest = z.object({ displayName: z.string().min(1).max(60) }).strict();
export type UpdateMeRequest = z.infer<typeof updateMeRequest>;

// ---------- events ----------
export const registerEventRequest = z
  .object({
    eventPolicy: policy,
    name: z.string().min(1).max(120),
    description: z.string().max(4000).optional(),
    location: z.string().max(200).optional(),
    imageUrl: z.string().url().max(500).optional(),
    createdTxHash: txHash.optional(),
  })
  .strict();
export type RegisterEventRequest = z.infer<typeof registerEventRequest>;

export const staffMemberDto = z.object({
  pkh,
  bp: z.number().int(),
  active: z.boolean(),
  displayName: z.string().nullable(),
  role: z.string().nullable(),
});
export type StaffMemberDto = z.infer<typeof staffMemberDto>;

export const eventStatus = z.enum(["OnSale", "Cancelled", "Distributing"]);

export const eventDto = z.object({
  eventPolicy: policy,
  name: z.string(),
  description: z.string().nullable(),
  location: z.string().nullable(),
  /** Wide cover (16:9) of the event page and cards. */
  imageUrl: z.string().nullable(),
  /** Square picture printed on the tickets. */
  ticketImageUrl: z.string().nullable(),
  organizerPkh: pkh,
  // on-chain state
  onChain: z.boolean(),
  status: eventStatus.nullable(),
  ticketPrice: lovelace.nullable(),
  maxTickets: z.number().nullable(),
  soldCount: z.number().nullable(),
  /** Tickets still available across currently open lots (0 once all lots are closed). */
  remainingCount: z.number().nullable().optional(),
  vouchersPerTicket: z.number().nullable(),
  /** Event voucher codes (lowercase hex, L2.12). */
  vouchers: z.array(z.string()).default([]),
  resaleFee: z.number().nullable(),
  maxResaleSurcharge: z.number().nullable(),
  eventDate: z.number().nullable(),
  distributionDate: z.number().nullable(),
  /** Gross ticket sales (price × sold) held in escrow until the split. */
  ticketSales: lovelace.nullable(),
  staff: z.array(staffMemberDto),
});
export type EventDto = z.infer<typeof eventDto>;

export const putStaffProfileRequest = z
  .object({ displayName: z.string().min(1).max(60), role: z.string().min(1).max(40) })
  .strict();
export type PutStaffProfileRequest = z.infer<typeof putStaffProfileRequest>;

export const staffViewDto = z.object({
  eventPolicy: policy,
  pkh,
  active: z.boolean(),
  bp: z.number(),
  eventDate: z.number(),
  distributionDate: z.number(),
  status: eventStatus,
  soldCount: z.number(),
  maxTickets: z.number(),
  expectedShare: lovelace,
  displayName: z.string().nullable(),
  role: z.string().nullable(),
});
export type StaffViewDto = z.infer<typeof staffViewDto>;

// ---------- tickets ----------
export const ticketStatus = z.enum(["locked", "listed", "resold", "retired", "burned"]);
export type TicketStatus = z.infer<typeof ticketStatus>;

export const voucherBalanceDto = z.object({
  code: z.string(),
  amount: z.number().int().min(0),
});
export type VoucherBalanceDto = z.infer<typeof voucherBalanceDto>;

export const ticketDto = z.object({
  eventPolicy: policy,
  eventName: z.string().nullable(),
  ticketImageUrl: z.string().nullable(),
  number: z.number(),
  owner: pkh,
  location: z.enum(["contract", "wallet", "burned"]),
  listed: lovelace.nullable(),
  originalPrice: lovelace,
  maxPrice: lovelace,
  /** Total remaining vouchers across all types. */
  vouchers: z.number(),
  /** Per-type voucher balances remaining on the ticket (L2.12). */
  voucherTypes: z.array(voucherBalanceDto).default([]),
  resaleClose: z.number(),
  withdrawFrom: z.number(),
  eventStatus,
  refundable: z.boolean(),
  /** Datum disagrees with the event (EC-L4-19): not resellable. */
  suspicious: z.boolean(),
});
export type TicketDto = z.infer<typeof ticketDto>;

/** What happened to the ticket, from the point of view of the person who held it. */
export const ticketAction = z.enum(["bought", "listed", "unlisted", "resold", "withdrawn", "refunded", "burned"]);
export type TicketAction = z.infer<typeof ticketAction>;

export const historyEntryDto = z.object({
  eventPolicy: policy,
  eventName: z.string().nullable(),
  ticketImageUrl: z.string().nullable(),
  number: z.number(),
  action: ticketAction,
  txHash: z.string(),
  updatedAt: z.string(),
});
export type HistoryEntryDto = z.infer<typeof historyEntryDto>;

export const myTicketsDto = z.object({ current: z.array(ticketDto), history: z.array(historyEntryDto) });
export type MyTicketsDto = z.infer<typeof myTicketsDto>;

/** The web reports a confirmed tx so the history is updated before the indexer catches up. */
export const recordTicketEventRequest = z
  .object({ eventPolicy: policy, number: z.number().int().min(1), status: ticketStatus, txHash: z.string().min(8).max(128) })
  .strict();
export type RecordTicketEventRequest = z.infer<typeof recordTicketEventRequest>;

// ---------- my transactions ----------
/** What a transaction meant for the signed-in person. */
export const transactionKind = z.enum([
  ...ticketAction.options,
  "bought_resale",
  "vouchers",
  "event_created",
  "event_cancelled",
  "event_changed",
  "payout_started",
  "lots_closed",
  "paid",
  "fee",
]);
export type TransactionKind = z.infer<typeof transactionKind>;

export const transactionDto = z.object({
  txHash: z.string(),
  kind: transactionKind,
  eventPolicy: policy.nullable(),
  eventName: z.string().nullable(),
  imageUrl: z.string().nullable(),
  tickets: z.array(z.number()),
  /** What came into the wallet minus what left, in lovelace; null on the mock chain. */
  net: z.string().nullable(),
  at: z.string(),
});
export type TransactionDto = z.infer<typeof transactionDto>;

// ---------- check-ins ----------
export const checkInRequest = z.object({ qr: z.string().min(10).max(4000) }).strict();
export type CheckInRequest = z.infer<typeof checkInRequest>;

export const checkInDto = z.object({
  eventPolicy: policy,
  ticketNumber: z.number(),
  staffPkh: pkh,
  checkedInAt: z.string(),
});
export type CheckInDto = z.infer<typeof checkInDto>;

/** The ticket owner's view: did this ticket already get in? */
export const checkInStatusDto = z.object({ checkedIn: z.boolean(), checkedInAt: z.string().nullable() });
export type CheckInStatusDto = z.infer<typeof checkInStatusDto>;

/** Tickets listed for resale whose holder already got in: nobody should buy them. */
export const usedTicketsDto = z.object({ numbers: z.array(z.number()) });
export type UsedTicketsDto = z.infer<typeof usedTicketsDto>;

/** The entry code the ticket owner's phone shows; it lasts seconds. */
export const ticketCodeDto = z.object({ qr: z.string() });
export type TicketCodeDto = z.infer<typeof ticketCodeDto>;

export const checkInBatchRequest = z
  .object({ items: z.array(z.object({ qr: z.string().min(10).max(4000), scannedAt: z.number().int() })).min(1).max(200) })
  .strict();
export type CheckInBatchRequest = z.infer<typeof checkInBatchRequest>;

export const checkInBatchResult = z.object({
  accepted: z.array(checkInDto),
  conflicts: z.array(z.object({ index: z.number(), reason: z.string() })),
});
export type CheckInBatchResult = z.infer<typeof checkInBatchResult>;

// ---------- voucher redemption (D-16, L2.12) ----------
// The guest shows a QR with REDEEM_PREFIX + amount (+ optional hex voucherCode) +
// their signed ticket QR; the bartender scans it, the guest approves (signs) on
// their phone, the bartender co-signs and submits.
export const REDEEM_PREFIX = "carrot-redeem:";
export const redeemCode = (amount: number, ticketQr: string, voucherCode?: string): string =>
  voucherCode ? `${REDEEM_PREFIX}${amount}:${voucherCode}:${ticketQr}` : `${REDEEM_PREFIX}${amount}:${ticketQr}`;
export function parseRedeemCode(code: string): { amount: number; voucherCode: string | null; ticketQr: string } | null {
  const trimmed = code.trim();
  const typed = /^carrot-redeem:([1-9]\d{0,2}):((?:[0-9a-f]{2}){1,16}):(\S+)$/.exec(trimmed);
  if (typed) {
    return { amount: Number(typed[1]), voucherCode: typed[2]!, ticketQr: typed[3]! };
  }
  const legacy = /^carrot-redeem:([1-9]\d{0,2}):(\S+)$/.exec(trimmed);
  return legacy ? { amount: Number(legacy[1]), voucherCode: null, ticketQr: legacy[2]! } : null;
}

/** Encode a UTF-8 voucher label (e.g. "DRINK") to lowercase hex. */
export function encodeVoucherCode(label: string): string {
  const bytes = new TextEncoder().encode(label.trim());
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Decode a hex voucher code (e.g. "4452494e4b") to a readable label ("DRINK"). */
export function decodeVoucherLabel(codeHex: string): string {
  if (!/^([0-9a-f]{2})+$/.test(codeHex)) return codeHex;
  try {
    const bytes = new Uint8Array(codeHex.length / 2);
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = parseInt(codeHex.slice(i * 2, i * 2 + 2), 16);
    }
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (/^[\x20-\x7e\u00a0-\uffff]+$/.test(text)) return text;
  } catch {
    // non-UTF8 bytes: fall back to hex
  }
  return codeHex;
}

export const redemptionStatus = z.enum(["awaiting_owner", "pending", "taken", "submitted", "expired", "cancelled"]);

export const scanRedemptionRequest = z.object({ code: z.string().min(10).max(4_000) }).strict();
export type ScanRedemptionRequest = z.infer<typeof scanRedemptionRequest>;

export const signRedemptionRequest = z
  .object({ unsignedTx: z.string().min(2).max(40_000), ownerWitness: z.string().max(4_000).default("") })
  .strict();
export type SignRedemptionRequest = z.input<typeof signRedemptionRequest>;

export const completeRedemptionRequest = z
  .object({ txHash: z.string().min(8).max(128), bodyHash: z.string().min(8).max(128) })
  .strict();
export type CompleteRedemptionRequest = z.infer<typeof completeRedemptionRequest>;

export const redemptionDto = z.object({
  id: z.string(),
  eventPolicy: policy,
  ticketNumber: z.number(),
  ownerPkh: pkh,
  staffPkh: pkh,
  amount: z.number(),
  /** Hex voucher code being redeemed, or null for legacy/untyped requests (L2.12). */
  voucherCode: z.string().nullable().default(null),
  unsignedTx: z.string(),
  ownerWitness: z.string(),
  bodyHash: z.string(),
  status: redemptionStatus,
  txHash: z.string().nullable(),
  expiresAt: z.string(),
});
export type RedemptionDto = z.infer<typeof redemptionDto>;

// ---------- dev chain bridge (mock only) ----------
export * from "./json.js";

/** CarrotClient methods the web may call through /dev/chain (createTicketQr needs a signer: /dev/ticket-qr). */
export const CHAIN_RPC_METHODS = [
  "getPlatformConfig",
  "listEvents",
  "getEvent",
  "getStaffView",
  "getTicketsByOwner",
  "getTicket",
  "getListedTickets",
  "quoteBuy",
  "quoteResale",
  "createEvent",
  "buyTicket",
  "markAbsent",
  "updateVouchers",
  "cancelEvent",
  "distribute",
  "releaseNextBatch",
  "closeLots",
  "listTicket",
  "unlistTicket",
  "buyResale",
  "buildRedeem",
  "withdrawTicket",
  "burnTicket",
  "claimRefund",
  "submit",
] as const;
export type ChainRpcMethod = (typeof CHAIN_RPC_METHODS)[number];
export const chainRpcRequest = z.object({ method: z.enum(CHAIN_RPC_METHODS), args: z.array(z.unknown()).max(6) }).strict();
/** Mock stand-in for Settings propose/apply: fee and pause changes, bigints as {"$bigint"}. */
export const devPlatformRequest = z.object({ method: z.literal("setPlatformConfig"), args: z.array(z.unknown()).max(1) }).strict();
export type DevPlatformRequest = z.infer<typeof devPlatformRequest>;
export type ChainRpcRequest = z.infer<typeof chainRpcRequest>;

// ---------- errors ----------
export const apiError = z.object({
  statusCode: z.number(),
  error: z.string(),
  message: z.string(),
  issues: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
});
export type ApiError = z.infer<typeof apiError>;

// ── staff by email / invite link ───────────────────────────────────────────
// Organizers add staff without handling key hashes: look up a Carrot user by
// email, or send an invite link that fills the wallet in when accepted.
export const lookupUserRequest = z
  .object({ email: z.string().trim().toLowerCase().pipe(z.string().email().max(254)) })
  .strict();
export type LookupUserRequest = z.input<typeof lookupUserRequest>;
export const walletParams = z.object({ pkh });
/** Where to pay someone: the address their wallet shows. Null if they never signed in. */
export const payoutAddressDto = z.object({ address: z.string().nullable() });
export type PayoutAddressDto = z.infer<typeof payoutAddressDto>;
export const lookupUserDto = z.object({ walletPkh: pkh, displayName: z.string().nullable(), email: z.string() });
export type LookupUserDto = z.infer<typeof lookupUserDto>;

export const inviteParams = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/, "not an invite") });
export const createInviteRequest = z.object({ role: z.string().trim().max(40).optional() }).strict();
export type CreateInviteRequest = z.infer<typeof createInviteRequest>;
export const inviteStatus = z.enum(["pending", "accepted", "expired"]);
export type InviteStatus = z.infer<typeof inviteStatus>;
export const inviteDto = z.object({
  token: z.string(),
  role: z.string().nullable(),
  inviterName: z.string().nullable(),
  /** Public key hash of the organizer (lets the page tell them it's their own link). */
  inviterPkh: pkh,
  status: inviteStatus,
  expiresAt: z.string(),
});
export type InviteDto = z.infer<typeof inviteDto>;
/** Only for the organizer who created the invite. */
export const inviteResultDto = z.object({
  status: inviteStatus,
  walletPkh: pkh.nullable(),
  displayName: z.string().nullable(),
});
export type InviteResultDto = z.infer<typeof inviteResultDto>;

// ── event photo ─────────────────────────────────────────────────────────────
/** cover: 16:9, event page and cards. ticket: square, printed on each ticket. */
export const eventImageKind = z.enum(["cover", "ticket"]);
export type EventImageKind = z.infer<typeof eventImageKind>;
export const EVENT_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const EVENT_IMAGE_MAX_BYTES = 1_000_000;
export const uploadEventImageRequest = z
  .object({
    kind: eventImageKind.default("cover"),
    contentType: z.enum(EVENT_IMAGE_TYPES),
    /** Base64 of the file; the browser shrinks photos before uploading. */
    data: z.string().min(8).max(Math.ceil((EVENT_IMAGE_MAX_BYTES * 4) / 3) + 4),
  })
  .strict();
export type UploadEventImageRequest = z.infer<typeof uploadEventImageRequest>;
