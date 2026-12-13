// Drizzle schema: the off-chain tables of the design document + the relay and
// indexer tables of the L4 plan. Display data, indexes and operational state
// only; nothing a validator checks is decided here.
import { sql } from "drizzle-orm";
import { bigint, boolean, index, integer, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

// `email` comes from the browser on social sign-in and is display data only.
// Only an email the backend verified itself (`email_verified`) is unique and can
// be looked up to add staff: an unverified one is just "what the user typed".
export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    email: text("email"),
    emailVerified: boolean("email_verified").notNull().default(false),
    displayName: text("display_name"),
    walletAddress: text("wallet_address").notNull().unique(),
    walletPkh: text("wallet_pkh").notNull().unique(),
    loginType: text("login_type", { enum: ["social", "extension", "dev"] }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("users_verified_email_key").on(t.email).where(sql`email_verified`)],
);

export const authNonces = pgTable("auth_nonces", {
  nonce: text("nonce").primaryKey(),
  walletAddress: text("wallet_address").notNull(),
  message: text("message").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  used: boolean("used").notNull().default(false),
});

export const events = pgTable("events", {
  eventPolicy: text("event_policy").primaryKey(),
  name: text("name").notNull(),
  description: text("description"),
  location: text("location"),
  imageUrl: text("image_url"),
  ticketImageUrl: text("ticket_image_url"),
  organizerPkh: text("organizer_pkh").notNull(),
  createdTxHash: text("created_tx_hash"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const staffProfiles = pgTable(
  "staff_profiles",
  {
    eventPolicy: text("event_policy")
      .notNull()
      .references(() => events.eventPolicy, { onDelete: "cascade" }),
    staffPkh: text("staff_pkh").notNull(),
    displayName: text("display_name"),
    role: text("role"),
  },
  (t) => [primaryKey({ columns: [t.eventPolicy, t.staffPkh] })],
);

// No FK to events: an event can exist on-chain without display metadata.
export const checkIns = pgTable(
  "check_ins",
  {
    eventPolicy: text("event_policy").notNull(),
    ticketNumber: integer("ticket_number").notNull(),
    staffPkh: text("staff_pkh").notNull(),
    checkedInAt: timestamp("checked_in_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.eventPolicy, t.ticketNumber] })],
);

export const TICKET_STATUSES = ["locked", "listed", "resold", "retired", "burned"] as const;

// One row per (ticket, tx, owner): a resale tx writes "resold" for the seller
// and "locked" for the buyer, hence owner_pkh in the key.
export const tickets = pgTable(
  "tickets",
  {
    eventPolicy: text("event_policy").notNull(),
    ticketNumber: integer("ticket_number").notNull(),
    ownerPkh: text("owner_pkh").notNull(),
    status: text("status", { enum: TICKET_STATUSES }).notNull(),
    txHash: text("tx_hash").notNull(),
    slot: bigint("slot", { mode: "number" }).notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.eventPolicy, t.ticketNumber, t.txHash, t.ownerPkh] }),
    index("tickets_owner_idx").on(t.ownerPkh),
    index("tickets_event_idx").on(t.eventPolicy),
  ],
);

export const REDEMPTION_STATUSES = ["awaiting_owner", "pending", "taken", "submitted", "expired", "cancelled"] as const;

export const redemptionRequests = pgTable(
  "redemption_requests",
  {
    id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
    eventPolicy: text("event_policy").notNull(),
    ticketNumber: integer("ticket_number").notNull(),
    ownerPkh: text("owner_pkh").notNull(),
    staffPkh: text("staff_pkh").notNull(),
    amount: integer("amount").notNull(),
    voucherCode: text("voucher_code"),
    unsignedTx: text("unsigned_tx").notNull(),
    ownerWitness: text("owner_witness").notNull().default(""),
    bodyHash: text("body_hash").notNull(),
    status: text("status", { enum: REDEMPTION_STATUSES }).notNull().default("pending"),
    txHash: text("tx_hash").unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("redemptions_staff_idx").on(t.staffPkh, t.status), index("redemptions_event_idx").on(t.eventPolicy)],
);

export const indexerCursor = pgTable("indexer_cursor", {
  name: text("name").primaryKey(),
  cursor: text("cursor").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const schema = { users, authNonces, events, staffProfiles, checkIns, tickets, redemptionRequests, indexerCursor };

export const staffInvites = pgTable("staff_invites", {
  token: text("token").primaryKey(),
  createdByPkh: text("created_by_pkh").notNull(),
  role: text("role"),
  acceptedPkh: text("accepted_pkh"),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const eventImages = pgTable(
  "event_images",
  {
    eventPolicy: text("event_policy").notNull(),
    kind: text("kind", { enum: ["cover", "ticket"] }).notNull().default("cover"),
    contentType: text("content_type").notNull(),
    /** Base64 of the image bytes. */
    data: text("data").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.eventPolicy, t.kind] })],
);
