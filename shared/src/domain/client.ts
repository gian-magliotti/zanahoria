import type {
  BuyQuote,
  CreateEventInput,
  DataSigner,
  EventView,
  Lovelace,
  Party,
  PlatformConfig,
  PolicyId,
  QrCheck,
  ResaleQuote,
  StaffView,
  TicketView,
  TxPlan,
  VerificationKeyHash,
} from "./types.js";

/**
 * Protocol SDK contract shared between L3 (provider) and L4 (consumer).
 *
 * Every transaction method builds an UNSIGNED transaction plan (`TxPlan`)
 * along with a human-readable summary; callers sign with the appropriate
 * wallet(s) and submit via `submit(signedTxHex)`.
 */
export interface CarrotClient {
  // Queries
  getPlatformConfig(): Promise<PlatformConfig>;
  listEvents(): Promise<EventView[]>;
  getEvent(eventPolicy: PolicyId): Promise<EventView | null>;
  getStaffView(eventPolicy: PolicyId, pkh: VerificationKeyHash): Promise<StaffView | null>;
  getTicketsByOwner(pkh: VerificationKeyHash): Promise<TicketView[]>;
  getTicket(eventPolicy: PolicyId, number: number): Promise<TicketView | null>;
  getListedTickets(eventPolicy?: PolicyId): Promise<TicketView[]>;
  quoteBuy(eventPolicy: PolicyId): Promise<BuyQuote>;
  quoteResale(eventPolicy: PolicyId, number: number): Promise<ResaleQuote>;

  // Transactions (return unsigned TxPlan)
  createEvent(input: CreateEventInput): Promise<TxPlan & { eventPolicy: PolicyId }>;
  buyTicket(eventPolicy: PolicyId, buyer: Party): Promise<TxPlan & { number: number }>;
  markAbsent(eventPolicy: PolicyId, staffPkh: VerificationKeyHash): Promise<TxPlan>;
  updateVouchers(
    eventPolicy: PolicyId,
    vouchers: string[],
    amount: number,
  ): Promise<TxPlan>;
  cancelEvent(eventPolicy: PolicyId): Promise<TxPlan>;
  distribute(eventPolicy: PolicyId): Promise<TxPlan>;
  releaseNextBatch(eventPolicy: PolicyId): Promise<TxPlan | null>;
  /** Build one batch of eligible lots. Requery after confirming it. */
  closeLots(eventPolicy: PolicyId): Promise<TxPlan>;
  listTicket(eventPolicy: PolicyId, number: number, price: Lovelace): Promise<TxPlan>;
  unlistTicket(eventPolicy: PolicyId, number: number): Promise<TxPlan>;
  buyResale(eventPolicy: PolicyId, number: number, buyer: Party): Promise<TxPlan>;
  buildRedeem(
    eventPolicy: PolicyId,
    number: number,
    amount: number,
    staffPkh: VerificationKeyHash,
    code?: string,
  ): Promise<TxPlan>;
  withdrawTicket(eventPolicy: PolicyId, number: number): Promise<TxPlan>;
  burnTicket(eventPolicy: PolicyId, number: number): Promise<TxPlan>;
  claimRefund(eventPolicy: PolicyId, number: number): Promise<TxPlan>;
  submit(signedTxHex: string): Promise<string>;

  // Signed ticket QR (CIP-8)
  createTicketQr(
    signer: DataSigner,
    eventPolicy: PolicyId,
    number: number,
  ): Promise<string>;
  verifyTicketQr(
    payload: string,
    opts: { now: number; maxAgeMs: number; skewMs: number },
  ): Promise<QrCheck>;
}
