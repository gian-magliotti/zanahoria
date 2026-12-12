import { describe, expect, it } from "vitest";

import {
  ADA_CURRENCY,
  BP,
  MAX_LOTS,
  MAX_STAFF,
  MIN_TICKET_PRICE,
  createEventInputSchema,
  eventDatumSchema,
  lotDatumSchema,
  platformConfigSchema,
  ticketDatumSchema,
} from "./index.js";

const PKH_ORG = "11".repeat(28);
const PKH_STAFF_1 = "22".repeat(28);
const PKH_STAFF_2 = "33".repeat(28);
const PKH_PLATFORM = "44".repeat(28);
const POLICY_ID = "aa".repeat(28);
const DRINK = "4452494e4b";

function validCreateEventInput() {
  return {
    organizer: PKH_ORG,
    currency: ADA_CURRENCY,
    ticketPrice: 10_000_000n,
    maxResaleSurcharge: 2_000, // +20%
    resaleFee: 500, // 5%
    maxTickets: 25,
    lotCount: 10,
    vouchersPerTicket: 2,
    staff: [
      { pkh: PKH_STAFF_1, payment: { kind: "Percentage" as const, bp: 1_500 } },
      { pkh: PKH_STAFF_2, payment: { kind: "Percentage" as const, bp: 0 } }, // D-18: 0% allowed
    ],
    eventDate: 1_800_000_000_000,
    distributionDate: 1_800_086_400_000,
  };
}

describe("shared domain Zod schemas (spec §5 and §7.1)", () => {
  it("accepts a valid CreateEvent input matching the spec", () => {
    const parsed = createEventInputSchema.parse(validCreateEventInput());
    expect(parsed.ticketPrice).toBe(10_000_000n);
    expect(parsed.staff).toHaveLength(2);
    expect(parsed.currency).toEqual(ADA_CURRENCY);
  });

  it("accepts CreateEvent at exact boundary values", () => {
    const input = {
      ...validCreateEventInput(),
      ticketPrice: MIN_TICKET_PRICE, // exactly 2 ADA
      maxResaleSurcharge: 0,
      resaleFee: BP,
      maxTickets: 1,
      lotCount: 1,
      vouchersPerTicket: 0,
      staff: [{ pkh: PKH_STAFF_1, payment: { kind: "Percentage" as const, bp: BP } }],
      eventDate: 1_800_000_000_000,
      distributionDate: 1_800_000_000_000, // event_date == distribution_date allowed
    };
    expect(createEventInputSchema.safeParse(input).success).toBe(true);
  });

  it("rejects ticketPrice below 2 ADA", () => {
    const res = createEventInputSchema.safeParse({
      ...validCreateEventInput(),
      ticketPrice: MIN_TICKET_PRICE - 1n,
    });
    expect(res.success).toBe(false);
  });

  it("rejects more than MAX_STAFF (10) staff members", () => {
    const staff = Array.from({ length: MAX_STAFF + 1 }, (_, i) => ({
      pkh: i.toString(16).padStart(2, "0").repeat(28),
      payment: { kind: "Percentage" as const, bp: 100 },
    }));
    const res = createEventInputSchema.safeParse({
      ...validCreateEventInput(),
      staff,
    });
    expect(res.success).toBe(false);
  });

  it("rejects staff percentages summing over 100% (10_000 bp)", () => {
    const res = createEventInputSchema.safeParse({
      ...validCreateEventInput(),
      staff: [
        { pkh: PKH_STAFF_1, payment: { kind: "Percentage" as const, bp: 6_000 } },
        { pkh: PKH_STAFF_2, payment: { kind: "Percentage" as const, bp: 4_001 } },
      ],
    });
    expect(res.success).toBe(false);
  });

  it("rejects duplicate staff PKHs", () => {
    const res = createEventInputSchema.safeParse({
      ...validCreateEventInput(),
      staff: [
        { pkh: PKH_STAFF_1, payment: { kind: "Percentage" as const, bp: 500 } },
        { pkh: PKH_STAFF_1, payment: { kind: "Percentage" as const, bp: 500 } },
      ],
    });
    expect(res.success).toBe(false);
  });

  it("rejects lotCount outside [1, min(maxTickets, MAX_LOTS)]", () => {
    expect(
      createEventInputSchema.safeParse({
        ...validCreateEventInput(),
        lotCount: 0,
      }).success,
    ).toBe(false);

    expect(
      createEventInputSchema.safeParse({
        ...validCreateEventInput(),
        maxTickets: 5,
        lotCount: 6,
      }).success,
    ).toBe(false);

    expect(
      createEventInputSchema.safeParse({
        ...validCreateEventInput(),
        maxTickets: 100,
        lotCount: MAX_LOTS + 1,
      }).success,
    ).toBe(false);
  });

  it("rejects inverted dates (eventDate > distributionDate)", () => {
    const res = createEventInputSchema.safeParse({
      ...validCreateEventInput(),
      eventDate: 1_800_086_400_000,
      distributionDate: 1_800_000_000_000,
    });
    expect(res.success).toBe(false);
  });

  it("rejects negative vouchersPerTicket", () => {
    const res = createEventInputSchema.safeParse({
      ...validCreateEventInput(),
      vouchersPerTicket: -1,
    });
    expect(res.success).toBe(false);
  });

  // L2.12: voucher codes.
  it("accepts voucher codes of 1 to 16 bytes, up to 10, repeats allowed", () => {
    const vouchers = [DRINK, DRINK, "41", "41".repeat(16), ...Array(6).fill("42")];
    expect(
      createEventInputSchema.safeParse({ ...validCreateEventInput(), vouchersPerTicket: 1, vouchers })
        .success,
    ).toBe(true);
  });

  it.each([
    ["more than 10 codes", 1, Array(11).fill(DRINK)],
    ["an empty code", 1, [DRINK, ""]],
    ["a code of 17 bytes", 1, ["41".repeat(17)]],
    ["codes with vouchersPerTicket = 0", 0, [DRINK]],
    ["no codes with vouchersPerTicket > 0", 2, []],
  ])("rejects %s", (_label, vouchersPerTicket, vouchers) => {
    expect(
      createEventInputSchema.safeParse({ ...validCreateEventInput(), vouchersPerTicket, vouchers })
        .success,
    ).toBe(false);
  });

  it("rejects non-ADA currency in MVP", () => {
    const res = createEventInputSchema.safeParse({
      ...validCreateEventInput(),
      currency: { policy: POLICY_ID, name: "555344" },
    });
    expect(res.success).toBe(false);
  });

  it("rejects negative staff bp or resaleFee outside [0, BP]", () => {
    expect(
      createEventInputSchema.safeParse({
        ...validCreateEventInput(),
        staff: [{ pkh: PKH_STAFF_1, payment: { kind: "Percentage" as const, bp: -1 } }],
      }).success,
    ).toBe(false);

    expect(
      createEventInputSchema.safeParse({
        ...validCreateEventInput(),
        resaleFee: BP + 1,
      }).success,
    ).toBe(false);
  });

  it("validates PlatformConfig, EventDatum, LotDatum, and TicketDatum", () => {
    expect(
      platformConfigSchema.safeParse({
        platformPkh: PKH_PLATFORM,
        feeBp: 250,
        feeFixed: 500_000n,
        resaleFeeBp: 100,
        paused: false,
      }).success,
    ).toBe(true);

    expect(
      lotDatumSchema.safeParse({
        eventPolicy: POLICY_ID,
        first: 1,
        last: 5,
        sold: 2,
      }).success,
    ).toBe(true);

    expect(
      lotDatumSchema.safeParse({
        eventPolicy: POLICY_ID,
        first: 5,
        last: 3,
        sold: 0,
      }).success,
    ).toBe(false);

    expect(
      eventDatumSchema.safeParse({
        organizer: PKH_ORG,
        eventPolicy: POLICY_ID,
        currency: ADA_CURRENCY,
        ticketPrice: 10_000_000n,
        maxResaleSurcharge: 2_000,
        resaleFee: 500,
        maxTickets: 10,
        lotCount: 2,
        vouchersPerTicket: 1,
        staff: [
          { pkh: PKH_STAFF_1, payment: { kind: "Percentage", bp: 1_000 }, active: true },
        ],
        eventDate: 1_800_000_000_000,
        distributionDate: 1_800_086_400_000,
        status: "OnSale",
        vouchers: [DRINK],
      }).success,
    ).toBe(true);

    expect(
      ticketDatumSchema.safeParse({
        eventPolicy: POLICY_ID,
        number: 1,
        owner: PKH_STAFF_2,
        organizer: PKH_ORG,
        currency: ADA_CURRENCY,
        originalPrice: 10_000_000n,
        maxPrice: 12_000_000n,
        resaleFee: 500,
        resaleClose: 1_800_000_000_000,
        withdrawFrom: 1_800_086_400_000,
        listed: null,
      }).success,
    ).toBe(true);
  });
});
