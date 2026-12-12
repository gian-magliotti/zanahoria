import { describe, expect, it } from "vitest";
import {
  ADA_CURRENCY,
  type EventDatum,
  type PlatformConfig,
  type TicketDatum,
} from "zanahoria-shared/domain";

import { calculateBuyQuote, calculateResaleQuote } from "./quote.js";

const SCRIPT_ADDR = "addr_test1wzwd5kjzn8s9tzt3sfmw7uk9wvz983kzxh9lcdpdaqe6szgct7jfl";
const PKH_ORG = "11".repeat(28);
const PKH_BUYER = "22".repeat(28);
const PKH_PLATFORM = "33".repeat(28);
const POLICY_ID = "aa".repeat(28);

const SAMPLE_EVENT: EventDatum = {
  organizer: PKH_ORG,
  eventPolicy: POLICY_ID,
  currency: ADA_CURRENCY,
  ticketPrice: 10_000_000n,
  maxResaleSurcharge: 2_000,
  resaleFee: 500,
  maxTickets: 25,
  lotCount: 10,
  vouchersPerTicket: 2,
  vouchers: ["4452494e4b"],
  staff: [],
  eventDate: 1_800_000_000_000,
  distributionDate: 1_800_086_400_000,
  status: "OnSale",
};

const SAMPLE_CONFIG: PlatformConfig = {
  platformPkh: PKH_PLATFORM,
  feeBp: 250, // 2.5% -> 250_000 lovelace (< min-UTxO -> needs padding!)
  feeFixed: 0n,
  resaleFeeBp: 100, // 1% -> 100_000 lovelace (< min-UTxO -> needs padding!)
  paused: false,
};

describe("Carrot quotes with Mesh min-UTxO (L3.5)", () => {
  it("computes quoteBuy = platformFee + ticketMinUtxo + referenceMinUtxo + feePadding", () => {
    const q = calculateBuyQuote({
      event: SAMPLE_EVENT,
      config: SAMPLE_CONFIG,
      ticketsAddress: SCRIPT_ADDR,
      referenceAddress: SCRIPT_ADDR,
      platformAddress: SCRIPT_ADDR,
    });

    expect(q.ticketPrice).toBe(10_000_000n);
    expect(q.breakdown.platformFee).toBe(250_000n);
    expect(q.breakdown.ticketMinUtxo).toBeGreaterThan(1_000_000n);
    expect(q.breakdown.referenceMinUtxo).toBeGreaterThan(1_000_000n);
    // 250_000 lovelace is below min-UTxO, so feePadding > 0
    expect(q.breakdown.feePadding).toBeGreaterThan(0n);

    expect(q.managementCost).toBe(
      q.breakdown.platformFee +
        q.breakdown.feePadding +
        q.breakdown.ticketMinUtxo +
        q.breakdown.referenceMinUtxo,
    );
    expect(q.total).toBe(q.ticketPrice + q.managementCost);
  });

  it("omits feePadding when platformFee is 0 (no output required, X-6)", () => {
    const q = calculateBuyQuote({
      event: SAMPLE_EVENT,
      config: { ...SAMPLE_CONFIG, feeBp: 0, feeFixed: 0n },
      ticketsAddress: SCRIPT_ADDR,
      referenceAddress: SCRIPT_ADDR,
      platformAddress: SCRIPT_ADDR,
    });

    expect(q.breakdown.platformFee).toBe(0n);
    expect(q.breakdown.feePadding).toBe(0n);
  });

  it("computes quoteResale with organizer + platform fees on originalPrice and min-UTxO padding", () => {
    const ticket: TicketDatum = {
      eventPolicy: POLICY_ID,
      number: 1,
      owner: PKH_BUYER,
      organizer: PKH_ORG,
      currency: ADA_CURRENCY,
      originalPrice: 10_000_000n,
      maxPrice: 12_000_000n,
      resaleFee: 500,
      resaleClose: 1_800_000_000_000,
      withdrawFrom: 1_800_086_400_000,
      listed: 11_000_000n,
    };

    const q = calculateResaleQuote({
      ticket,
      config: SAMPLE_CONFIG,
      sellerAddress: SCRIPT_ADDR,
      organizerAddress: SCRIPT_ADDR,
      platformAddress: SCRIPT_ADDR,
    });

    expect(q.resalePrice).toBe(11_000_000n);
    expect(q.organizerFee).toBe(500_000n);
    expect(q.platformFee).toBe(100_000n);
    expect(q.sellerPayout).toBe(11_000_000n);
    expect(q.feePadding).toBeGreaterThan(0n);
    expect(q.total).toBe(q.resalePrice + q.organizerFee + q.platformFee + q.feePadding);
  });
});
