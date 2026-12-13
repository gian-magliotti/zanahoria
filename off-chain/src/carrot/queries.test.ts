import type { IFetcher, UTxO } from "@meshsdk/core";
import { describe, expect, it } from "vitest";
import {
  ADA_CURRENCY,
  EVENT_TOKEN_NAME,
  type EventDatum,
  LOT_TOKEN_NAME,
  type LotDatum,
  type TicketDatum,
  voucherTokenName,
} from "zanahoria-shared/domain";

import { encodeEventDatum, encodeLotDatum, encodeTicketDatum } from "./codec.js";
import { referenceTokenName, userTokenName } from "./formulas.js";
import {
  getEvent,
  getListedTickets,
  getTicket,
  getTicketsByOwner,
  listEvents,
  type QueryAddresses,
  readVouchersFromUtxos,
} from "./queries.js";

/** Voucher types of the fixtures: "VOUCHER_DRINK" and "VOUCHER_MERCH" (L2.12). */
const DRINK_CODE = "4452494e4b";
const MERCH_CODE = "4d45524348";
const DRINK_VOUCHER = voucherTokenName(DRINK_CODE);
const MERCH_VOUCHER = voucherTokenName(MERCH_CODE);

const ADDRESSES: QueryAddresses = {
  eventAddress: "addr_test1w_event",
  lotAddress: "addr_test1w_lot",
  ticketsAddress: "addr_test1w_tickets",
};

const PKH_ORG = "11".repeat(28);
const PKH_OWNER_1 = "22".repeat(28);
const PKH_OWNER_2 = "33".repeat(28);
const POLICY_E = "aa".repeat(28);

const EVENT_DATUM: EventDatum = {
  organizer: PKH_ORG,
  eventPolicy: POLICY_E,
  currency: ADA_CURRENCY,
  ticketPrice: 10_000_000n,
  maxResaleSurcharge: 2_000,
  resaleFee: 500,
  maxTickets: 10,
  lotCount: 2,
  vouchersPerTicket: 2,
  vouchers: ["4452494e4b"],
  staff: [],
  eventDate: 1_800_000_000_000,
  distributionDate: 1_800_086_400_000,
  status: "OnSale",
};

const LOT_1: LotDatum = { eventPolicy: POLICY_E, first: 1, last: 5, sold: 3 };
const LOT_2: LotDatum = { eventPolicy: POLICY_E, first: 6, last: 10, sold: 2 };

const TICKET_1: TicketDatum = {
  eventPolicy: POLICY_E,
  number: 1,
  owner: PKH_OWNER_1,
  organizer: PKH_ORG,
  currency: ADA_CURRENCY,
  originalPrice: 10_000_000n,
  maxPrice: 12_000_000n,
  resaleFee: 500,
  resaleClose: 1_800_000_000_000,
  withdrawFrom: 1_800_086_400_000,
  listed: 11_000_000n,
};

const TICKET_2: TicketDatum = {
  ...TICKET_1,
  number: 2,
  owner: PKH_OWNER_2,
  listed: null,
};

// Re-deposited ticket with forged resaleClose != event.eventDate (EC-L2-14)
const TICKET_SUSPICIOUS: TicketDatum = {
  ...TICKET_1,
  number: 3,
  owner: PKH_OWNER_1,
  resaleClose: 1_900_000_000_000,
  listed: 11_000_000n,
};

function makeUtxo(
  address: string,
  idx: number,
  amount: { unit: string; quantity: string }[],
  plutusData?: string,
): UTxO {
  return {
    input: { txHash: "00".repeat(32), outputIndex: idx },
    output: { address, amount, plutusData },
  };
}

function makeFixtureFetcher(): IFetcher {
  const byAddress: Record<string, UTxO[]> = {
    [ADDRESSES.eventAddress]: [
      // Valid event UTxO
      makeUtxo(
        ADDRESSES.eventAddress,
        0,
        [
          { unit: "lovelace", quantity: "2000000" },
          { unit: POLICY_E + EVENT_TOKEN_NAME, quantity: "1" },
        ],
        encodeEventDatum(EVENT_DATUM).cbor,
      ),
      // Garbage UTxO: no EVENT token (X-13)
      makeUtxo(
        ADDRESSES.eventAddress,
        1,
        [{ unit: "lovelace", quantity: "2000000" }],
        encodeEventDatum(EVENT_DATUM).cbor,
      ),
      // Garbage UTxO: malformed datum (X-13)
      makeUtxo(
        ADDRESSES.eventAddress,
        2,
        [
          { unit: "lovelace", quantity: "2000000" },
          { unit: POLICY_E + EVENT_TOKEN_NAME, quantity: "1" },
        ],
        "deadbeef",
      ),
    ],
    [ADDRESSES.lotAddress]: [
      makeUtxo(
        ADDRESSES.lotAddress,
        0,
        [
          { unit: "lovelace", quantity: "2000000" },
          { unit: POLICY_E + LOT_TOKEN_NAME, quantity: "1" },
        ],
        encodeLotDatum(LOT_2).cbor,
      ),
      makeUtxo(
        ADDRESSES.lotAddress,
        1,
        [
          { unit: "lovelace", quantity: "2000000" },
          { unit: POLICY_E + LOT_TOKEN_NAME, quantity: "1" },
        ],
        encodeLotDatum(LOT_1).cbor,
      ),
      // Garbage lot UTxO without LOT token (X-13)
      makeUtxo(
        ADDRESSES.lotAddress,
        2,
        [{ unit: "lovelace", quantity: "2000000" }],
        encodeLotDatum(LOT_1).cbor,
      ),
    ],
    [ADDRESSES.ticketsAddress]: [
      makeUtxo(
        ADDRESSES.ticketsAddress,
        0,
        [
          { unit: "lovelace", quantity: "2000000" },
          { unit: POLICY_E + userTokenName(1), quantity: "1" },
          { unit: POLICY_E + DRINK_VOUCHER, quantity: "2" },
          { unit: POLICY_E + MERCH_VOUCHER, quantity: "1" },
        ],
        encodeTicketDatum(TICKET_1).cbor,
      ),
      makeUtxo(
        ADDRESSES.ticketsAddress,
        1,
        [
          { unit: "lovelace", quantity: "2000000" },
          { unit: POLICY_E + userTokenName(2), quantity: "1" },
        ],
        encodeTicketDatum(TICKET_2).cbor,
      ),
      makeUtxo(
        ADDRESSES.ticketsAddress,
        2,
        [
          { unit: "lovelace", quantity: "2000000" },
          { unit: POLICY_E + userTokenName(3), quantity: "1" },
        ],
        encodeTicketDatum(TICKET_SUSPICIOUS).cbor,
      ),
      // Garbage UTxO: no 222 token (X-13)
      makeUtxo(
        ADDRESSES.ticketsAddress,
        3,
        [{ unit: "lovelace", quantity: "2000000" }],
        encodeTicketDatum(TICKET_1).cbor,
      ),
    ],
  };

  return {
    fetchAddressUTxOs: async (address: string) => byAddress[address] ?? [],
  } as unknown as IFetcher;
}

describe("Carrot chain queries (L3.6)", () => {
  it("builds EventView with sorted lots, soldCount = sum(sold), and ignores garbage UTxOs (X-13)", async () => {
    const fetcher = makeFixtureFetcher();
    const events = await listEvents(fetcher, ADDRESSES);
    expect(events).toHaveLength(1);

    const ev = await getEvent(fetcher, ADDRESSES, POLICY_E);
    expect(ev).not.toBeNull();
    expect(ev!.soldCount).toBe(5);
    expect(ev!.remainingCount).toBe(5);
    expect(ev!.lots.map((l) => [l.first, l.last, l.sold])).toEqual([
      [1, 5, 3],
      [6, 10, 2],
    ]);
  });

  it("filters tickets by owner and reads voucher balances", async () => {
    const fetcher = makeFixtureFetcher();
    const owner1 = await getTicketsByOwner(fetcher, ADDRESSES, PKH_OWNER_1);
    const owner2 = await getTicketsByOwner(fetcher, ADDRESSES, PKH_OWNER_2);

    expect(owner1.map((t) => t.number).sort()).toEqual([1, 3]);
    expect(owner2).toHaveLength(1);
    expect(owner2[0]!.vouchers).toEqual([]);
    expect(owner2[0]!.vouchersRemaining).toBe(0);

    const t1 = await getTicket(fetcher, ADDRESSES, POLICY_E, 1);
    expect(t1?.vouchers).toEqual([
      { code: DRINK_CODE, amount: 2 },
      { code: MERCH_CODE, amount: 1 },
    ]);
    expect(t1?.vouchersRemaining).toBe(3);
    expect(t1?.suspicious).toBe(false);

    // Wallet-level voucher aggregation across multiple withdrawn UTxOs
    const walletBalances = readVouchersFromUtxos(
      [
        makeUtxo("addr_test1_wallet", 0, [
          { unit: "lovelace", quantity: "2000000" },
          { unit: POLICY_E + DRINK_VOUCHER, quantity: "1" },
        ]),
        makeUtxo("addr_test1_wallet", 1, [
          { unit: "lovelace", quantity: "2000000" },
          { unit: POLICY_E + DRINK_VOUCHER, quantity: "2" },
          { unit: POLICY_E + MERCH_VOUCHER, quantity: "1" },
        ]),
      ],
      POLICY_E,
    );
    expect(walletBalances).toEqual([
      { code: DRINK_CODE, amount: 3 },
      { code: MERCH_CODE, amount: 1 },
    ]);
  });

  it("marks tickets with inconsistent datum as suspicious and excludes them from getListedTickets (EC-L2-14)", async () => {
    const fetcher = makeFixtureFetcher();
    const t3 = await getTicket(fetcher, ADDRESSES, POLICY_E, 3);
    expect(t3?.suspicious).toBe(true);

    const listed = await getListedTickets(fetcher, ADDRESSES);
    expect(listed.map((t) => t.number)).toEqual([1]);
  });

  it("preserves soldCount from CIP-68 reference tokens after lots are closed and sets remainingCount to open capacity", async () => {
    const refAddress = "addr_test1w_ref";
    const addresses: QueryAddresses = {
      ...ADDRESSES,
      ticketReferenceAddress: refAddress,
    };
    const eventUtxo = makeUtxo(
      ADDRESSES.eventAddress,
      0,
      [
        { unit: "lovelace", quantity: "2000000" },
        { unit: POLICY_E + EVENT_TOKEN_NAME, quantity: "1" },
      ],
      encodeEventDatum(EVENT_DATUM).cbor,
    );
    const refUtxos = [1, 2, 3, 6].map((n, idx) =>
      makeUtxo(refAddress, idx, [
        { unit: "lovelace", quantity: "2000000" },
        { unit: POLICY_E + referenceTokenName(n), quantity: "1" },
      ]),
    );

    // Case 1: Lot 1 (1..5, sold 3) closed; Lot 2 (6..10, sold 2) still open -> 3 + 2 = 5 sold, 3 remaining
    const partialFetcher = {
      fetchAddressUTxOs: async (addr: string) => {
        if (addr === ADDRESSES.eventAddress) return [eventUtxo];
        if (addr === ADDRESSES.lotAddress) {
          return [
            makeUtxo(
              ADDRESSES.lotAddress,
              0,
              [
                { unit: "lovelace", quantity: "2000000" },
                { unit: POLICY_E + LOT_TOKEN_NAME, quantity: "1" },
              ],
              encodeLotDatum(LOT_2).cbor,
            ),
          ];
        }
        if (addr === refAddress) return refUtxos;
        return [];
      },
    } as unknown as IFetcher;

    const partial = await getEvent(partialFetcher, addresses, POLICY_E);
    expect(partial!.soldCount).toBe(5);
    expect(partial!.remainingCount).toBe(3);

    // Case 2: All lots closed -> soldCount still reflects all 4 reference NFTs, remainingCount = 0
    const allClosedFetcher = {
      fetchAddressUTxOs: async (addr: string) => {
        if (addr === ADDRESSES.eventAddress) return [eventUtxo];
        if (addr === refAddress) return refUtxos;
        return [];
      },
    } as unknown as IFetcher;

    const closed = await getEvent(allClosedFetcher, addresses, POLICY_E);
    expect(closed!.soldCount).toBe(4);
    expect(closed!.remainingCount).toBe(0);
    expect(closed!.lots).toEqual([]);
  });
});
