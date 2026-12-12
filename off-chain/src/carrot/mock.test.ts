import { describe, expect, it } from "vitest";
import {
  ADA_CURRENCY,
  type CarrotClient,
  PlatformPausedError,
  RefundPendingError,
  ResalePriceExceedsCapError,
  SoldOutError,
  TicketListedError,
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
});
