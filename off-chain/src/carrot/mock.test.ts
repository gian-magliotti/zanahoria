import { describe, expect, it } from "vitest";
import {
  ADA_CURRENCY,
  type CarrotClient,
  InvalidEventStateError,
  PlatformPausedError,
  RefundPendingError,
  ResalePriceExceedsCapError,
  SoldOutError,
  TicketListedError,
  ValidationError,
} from "zanahoria-shared/domain";

import { createMockCarrotClient } from "./mock.js";

const PKH_ORG = "11".repeat(28);
const PKH_STAFF = "22".repeat(28);
const PKH_BUYER_1 = "33".repeat(28);
const PKH_BUYER_2 = "44".repeat(28);

describe("createMockCarrotClient (L3.1 contract)", () => {
  it("satisfies the CarrotClient interface", () => {
    const client: CarrotClient = createMockCarrotClient();
    expect(typeof client.getPlatformConfig).toBe("function");
    expect(typeof client.createEvent).toBe("function");
    expect(typeof client.buyTicket).toBe("function");
    expect(typeof client.submit).toBe("function");
    expect(typeof client.createTicketQr).toBe("function");
    expect(typeof client.verifyTicketQr).toBe("function");
  });

  it("buys tickets until sold out and throws SoldOutError on the next buy", async () => {
    const now = 1_800_000_000_000;
    const client = createMockCarrotClient({ now: () => now });

    const created = await client.createEvent({
      organizer: PKH_ORG,
      currency: ADA_CURRENCY,
      ticketPrice: 10_000_000n,
      maxResaleSurcharge: 2_000,
      resaleFee: 500,
      maxTickets: 3,
      lotCount: 3,
      vouchersPerTicket: 2,
      staff: [{ pkh: PKH_STAFF, payment: { kind: "Percentage", bp: 1_000 } }],
      eventDate: now + 86_400_000,
      distributionDate: now + 172_800_000,
    });
    await client.submit(created.unsignedTxHex);

    const nums: number[] = [];
    for (let i = 0; i < 3; i++) {
      const bought = await client.buyTicket(created.eventPolicy, { pkh: PKH_BUYER_1 });
      await client.submit(bought.unsignedTxHex);
      nums.push(bought.number);
    }

    expect(new Set(nums).size).toBe(3);
    const ev = await client.getEvent(created.eventPolicy);
    expect(ev?.soldCount).toBe(3);

    await expect(
      client.buyTicket(created.eventPolicy, { pkh: PKH_BUYER_2 }),
    ).rejects.toThrow(SoldOutError);
  });

  it("rejects listing a ticket above maxPrice", async () => {
    const now = 1_800_000_000_000;
    const client = createMockCarrotClient({ now: () => now });

    const created = await client.createEvent({
      organizer: PKH_ORG,
      currency: ADA_CURRENCY,
      ticketPrice: 10_000_000n,
      maxResaleSurcharge: 2_000, // maxPrice = 12_000_000n
      resaleFee: 500,
      maxTickets: 5,
      lotCount: 2,
      vouchersPerTicket: 1,
      staff: [{ pkh: PKH_STAFF, payment: { kind: "Percentage", bp: 1_000 } }],
      eventDate: now + 86_400_000,
      distributionDate: now + 172_800_000,
    });
    await client.submit(created.unsignedTxHex);

    const bought = await client.buyTicket(created.eventPolicy, { pkh: PKH_BUYER_1 });
    await client.submit(bought.unsignedTxHex);

    await expect(
      client.listTicket(created.eventPolicy, bought.number, 12_000_001n),
    ).rejects.toThrow(ResalePriceExceedsCapError);
  });

  it("rejects redeeming vouchers while the ticket is listed", async () => {
    const now = 1_800_000_000_000;
    const client = createMockCarrotClient({ now: () => now });

    const created = await client.createEvent({
      organizer: PKH_ORG,
      currency: ADA_CURRENCY,
      ticketPrice: 10_000_000n,
      maxResaleSurcharge: 2_000,
      resaleFee: 500,
      maxTickets: 5,
      lotCount: 2,
      vouchersPerTicket: 2,
      staff: [{ pkh: PKH_STAFF, payment: { kind: "Percentage", bp: 1_000 } }],
      eventDate: now + 86_400_000,
      distributionDate: now + 172_800_000,
    });
    await client.submit(created.unsignedTxHex);

    const bought = await client.buyTicket(created.eventPolicy, { pkh: PKH_BUYER_1 });
    await client.submit(bought.unsignedTxHex);

    const listed = await client.listTicket(created.eventPolicy, bought.number, 10_000_000n);
    await client.submit(listed.unsignedTxHex);

    await expect(
      client.buildRedeem(created.eventPolicy, bought.number, 1, PKH_STAFF),
    ).rejects.toThrow(TicketListedError);
  });

  it("respects platform pause on Buy/List/BuyResale while allowing Unlist/Redeem/Withdraw", async () => {
    let now = 1_800_000_000_000;
    const client = createMockCarrotClient({ now: () => now });

    const created = await client.createEvent({
      organizer: PKH_ORG,
      currency: ADA_CURRENCY,
      ticketPrice: 10_000_000n,
      maxResaleSurcharge: 1_000,
      resaleFee: 500,
      maxTickets: 5,
      lotCount: 2,
      vouchersPerTicket: 1,
      staff: [{ pkh: PKH_STAFF, payment: { kind: "Percentage", bp: 1_000 } }],
      eventDate: now + 86_400_000,
      distributionDate: now + 172_800_000,
    });
    await client.submit(created.unsignedTxHex);

    const bought = await client.buyTicket(created.eventPolicy, { pkh: PKH_BUYER_1 });
    await client.submit(bought.unsignedTxHex);
    const listed = await client.listTicket(created.eventPolicy, bought.number, 10_000_000n);
    await client.submit(listed.unsignedTxHex);

    client.setPlatformConfig({ paused: true });

    await expect(
      client.buyTicket(created.eventPolicy, { pkh: PKH_BUYER_2 }),
    ).rejects.toThrow(PlatformPausedError);
    await expect(
      client.buyResale(created.eventPolicy, bought.number, { pkh: PKH_BUYER_2 }),
    ).rejects.toThrow(PlatformPausedError);

    // Invariant 6: Unlist and Redeem never read Settings
    const unlisted = await client.unlistTicket(created.eventPolicy, bought.number);
    await client.submit(unlisted.unsignedTxHex);
    const redeemed = await client.buildRedeem(created.eventPolicy, bought.number, 1, PKH_STAFF);
    await client.submit(redeemed.unsignedTxHex);

    const ticket = await client.getTicket(created.eventPolicy, bought.number);
    expect(ticket?.vouchersRemaining).toBe(0);
    expect(ticket?.listed).toBeNull();
  });

  it("rejects a listed resale after the organizer cancels the event", async () => {
    const now = 1_800_000_000_000;
    const client = createMockCarrotClient({ now: () => now });
    const event = await client.createEvent({
      organizer: PKH_ORG,
      ticketPrice: 2_000_000n,
      maxResaleSurcharge: 1_000,
      resaleFee: 500,
      maxTickets: 1,
      lotCount: 1,
      vouchersPerTicket: 0,
      staff: [],
      eventDate: now + 86_400_000,
      distributionDate: now + 172_800_000,
    });
    await client.submit(event.unsignedTxHex);
    const ticket = await client.buyTicket(event.eventPolicy, { pkh: PKH_BUYER_1 });
    await client.submit(ticket.unsignedTxHex);
    const listed = await client.listTicket(event.eventPolicy, ticket.number, 2_000_000n);
    await client.submit(listed.unsignedTxHex);
    const cancelled = await client.cancelEvent(event.eventPolicy);
    await client.submit(cancelled.unsignedTxHex);

    await expect(client.buyResale(event.eventPolicy, ticket.number, { pkh: PKH_BUYER_2 }))
      .rejects.toThrow(InvalidEventStateError);
    expect((await client.getTicket(event.eventPolicy, ticket.number))?.owner).toBe(PKH_BUYER_1);
  });

  it("guards against burning a ticket with an unclaimed refund on a cancelled event", async () => {
    const now = 1_800_000_000_000;
    const client = createMockCarrotClient({ now: () => now });

    const created = await client.createEvent({
      organizer: PKH_ORG,
      currency: ADA_CURRENCY,
      ticketPrice: 10_000_000n,
      maxResaleSurcharge: 1_000,
      resaleFee: 500,
      maxTickets: 5,
      lotCount: 1,
      vouchersPerTicket: 0,
      staff: [],
      eventDate: now + 86_400_000,
      distributionDate: now + 172_800_000,
    });
    await client.submit(created.unsignedTxHex);

    const bought = await client.buyTicket(created.eventPolicy, { pkh: PKH_BUYER_1 });
    await client.submit(bought.unsignedTxHex);

    const cancelled = await client.cancelEvent(created.eventPolicy);
    await client.submit(cancelled.unsignedTxHex);

    const withdrawn = await client.withdrawTicket(created.eventPolicy, bought.number);
    await client.submit(withdrawn.unsignedTxHex);

    await expect(
      client.burnTicket(created.eventPolicy, bought.number),
    ).rejects.toThrow(RefundPendingError);
  });

  it("assigns typed vouchers round-robin (full cycle, repeats, zero-voucher) and redeems per type (L2.12)", async () => {
    const now = 1_800_000_000_000;
    const client = createMockCarrotClient({ now: () => now });
    const DRINK = Buffer.from("DRINK").toString("hex");
    const MERCH = Buffer.from("MERCH").toString("hex");
    const VIP = Buffer.from("VIP").toString("hex");

    // 1. Full round-robin cycle with repeats: ["DRINK", "DRINK", "MERCH"], 1 per ticket across 6 tickets
    const ev1 = await client.createEvent({
      organizer: PKH_ORG,
      currency: ADA_CURRENCY,
      ticketPrice: 10_000_000n,
      maxResaleSurcharge: 1_000,
      resaleFee: 500,
      maxTickets: 6,
      lotCount: 1,
      vouchersPerTicket: 1,
      vouchers: [DRINK, DRINK, MERCH],
      staff: [{ pkh: PKH_STAFF, payment: { kind: "Percentage", bp: 1_000 } }],
      eventDate: now + 86_400_000,
      distributionDate: now + 172_800_000,
    });
    await client.submit(ev1.unsignedTxHex);

    const expectedCycle = [DRINK, DRINK, MERCH, DRINK, DRINK, MERCH];
    for (let i = 0; i < 6; i++) {
      const buy = await client.buyTicket(ev1.eventPolicy, { pkh: PKH_BUYER_1 });
      await client.submit(buy.unsignedTxHex);
      const t = await client.getTicket(ev1.eventPolicy, buy.number);
      expect(t?.vouchers).toEqual([{ code: expectedCycle[i], amount: 1 }]);
      expect(t?.vouchersRemaining).toBe(1);
    }

    // Ticket #1 holds DRINK only -> redeeming MERCH (a code it doesn't have) fails
    await expect(
      client.buildRedeem(ev1.eventPolicy, 1, 1, PKH_STAFF, MERCH),
    ).rejects.toThrow(ValidationError);

    // 2. Multiple voucher types on one ticket + updateVouchers mid-sale
    const ev2 = await client.createEvent({
      organizer: PKH_ORG,
      currency: ADA_CURRENCY,
      ticketPrice: 10_000_000n,
      maxResaleSurcharge: 1_000,
      resaleFee: 500,
      maxTickets: 4,
      lotCount: 1,
      vouchersPerTicket: 2,
      vouchers: [DRINK, DRINK, MERCH],
      staff: [{ pkh: PKH_STAFF, payment: { kind: "Percentage", bp: 1_000 } }],
      eventDate: now + 86_400_000,
      distributionDate: now + 172_800_000,
    });
    await client.submit(ev2.unsignedTxHex);

    // Ticket #1 gets DRINK:2; Ticket #2 gets DRINK:1, MERCH:1
    const b1 = await client.buyTicket(ev2.eventPolicy, { pkh: PKH_BUYER_1 });
    await client.submit(b1.unsignedTxHex);
    const b2 = await client.buyTicket(ev2.eventPolicy, { pkh: PKH_BUYER_1 });
    await client.submit(b2.unsignedTxHex);

    expect((await client.getTicket(ev2.eventPolicy, 1))?.vouchers).toEqual([
      { code: DRINK, amount: 2 },
    ]);
    expect((await client.getTicket(ev2.eventPolicy, 2))?.vouchers).toEqual([
      { code: DRINK, amount: 1 },
      { code: MERCH, amount: 1 },
    ]);

    // Multi-type ticket #2: omitting code throws ValidationError
    await expect(
      client.buildRedeem(ev2.eventPolicy, 2, 1, PKH_STAFF),
    ).rejects.toThrow(ValidationError);

    // Redeem MERCH leaves DRINK intact
    const rMerch = await client.buildRedeem(ev2.eventPolicy, 2, 1, PKH_STAFF, MERCH);
    await client.submit(rMerch.unsignedTxHex);
    const t2After = await client.getTicket(ev2.eventPolicy, 2);
    expect(t2After?.vouchers).toEqual([{ code: DRINK, amount: 1 }]);
    expect(t2After?.vouchersRemaining).toBe(1);

    // UpdateVouchers mid-sale to [VIP], amount=2 -> future ticket #3 gets VIP:2, existing untouched
    await expect(
      client.updateVouchers(ev2.eventPolicy, [], 2),
    ).rejects.toThrow(ValidationError);
    const upd = await client.updateVouchers(ev2.eventPolicy, [VIP], 2);
    await client.submit(upd.unsignedTxHex);

    const b3 = await client.buyTicket(ev2.eventPolicy, { pkh: PKH_BUYER_2 });
    await client.submit(b3.unsignedTxHex);
    expect((await client.getTicket(ev2.eventPolicy, 3))?.vouchers).toEqual([
      { code: VIP, amount: 2 },
    ]);

    // 3. Zero-voucher event
    const ev0 = await client.createEvent({
      organizer: PKH_ORG,
      currency: ADA_CURRENCY,
      ticketPrice: 10_000_000n,
      maxResaleSurcharge: 1_000,
      resaleFee: 500,
      maxTickets: 2,
      lotCount: 1,
      vouchersPerTicket: 0,
      vouchers: [],
      staff: [{ pkh: PKH_STAFF, payment: { kind: "Percentage", bp: 1_000 } }],
      eventDate: now + 86_400_000,
      distributionDate: now + 172_800_000,
    });
    await client.submit(ev0.unsignedTxHex);
    const b0 = await client.buyTicket(ev0.eventPolicy, { pkh: PKH_BUYER_1 });
    await client.submit(b0.unsignedTxHex);
    const t0 = await client.getTicket(ev0.eventPolicy, 1);
    expect(t0?.vouchers).toEqual([]);
    expect(t0?.vouchersRemaining).toBe(0);
    await expect(
      client.buildRedeem(ev0.eventPolicy, 1, 1, PKH_STAFF),
    ).rejects.toThrow(ValidationError);
  });

  it("preserves soldCount after closeLots and allows distribute + release", async () => {
    let now = 1_800_000_000_000;
    const client = createMockCarrotClient({ now: () => now });

    const created = await client.createEvent({
      organizer: PKH_ORG,
      currency: ADA_CURRENCY,
      ticketPrice: 10_000_000n,
      maxResaleSurcharge: 1_000,
      resaleFee: 500,
      maxTickets: 10,
      lotCount: 2,
      vouchersPerTicket: 0,
      vouchers: [],
      staff: [{ pkh: PKH_STAFF, payment: { kind: "Percentage", bp: 2_000 } }],
      eventDate: now + 86_400_000,
      distributionDate: now + 172_800_000,
    });
    await client.submit(created.unsignedTxHex);

    const buy = await client.buyTicket(created.eventPolicy, { pkh: PKH_BUYER_1 });
    await client.submit(buy.unsignedTxHex);

    // Move past eventDate and close all lots before distribute
    now += 86_400_001;
    const close = await client.closeLots(created.eventPolicy);
    await client.submit(close.unsignedTxHex);

    const afterClose = await client.getEvent(created.eventPolicy);
    expect(afterClose?.soldCount).toBe(1);
    expect(afterClose?.remainingCount).toBe(0);
    expect(afterClose?.lots).toEqual([]);

    // Move past distributionDate, start split, and release escrow
    now += 86_400_000;
    const dist = await client.distribute(created.eventPolicy);
    await client.submit(dist.unsignedTxHex);

    const rel = await client.releaseNextBatch(created.eventPolicy);
    expect(rel).not.toBeNull();
    await client.submit(rel!.unsignedTxHex);
    expect(await client.releaseNextBatch(created.eventPolicy)).toBeNull();
  });
});
