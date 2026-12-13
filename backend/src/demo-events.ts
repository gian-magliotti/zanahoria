// Fictional events of the demo, created on the mock chain at boot (seed.ts) and on
// preprod with create-demo-events.ts. Pictures: backend/assets/demo/<slug>-{cover,ticket}.jpg.
import { readFile } from "node:fs/promises";
import { api, type CreateEventInput } from "zanahoria-shared";

export interface DemoEvent {
  slug: string;
  name: string;
  location: string;
  description: string;
  priceAda: number;
  tickets: number;
  /** One voucher of each type per ticket. */
  vouchers: string[];
  resaleFeePct: number;
  resaleMarkupPct: number;
  /** Doors open / payout, Argentina time. */
  date: string;
  payout: string;
}

export const DEMO_EVENTS: DemoEvent[] = [
  {
    slug: "basement-pulse",
    name: "Basement Pulse",
    location: "Warehouse Zero, Buenos Aires",
    description:
      "A night of techno in a Barracas warehouse, with three DJ sets and a live synth set. Doors open at 11:00 PM.\n\nEach ticket includes a voucher for water or a soft drink.",
    priceAda: 18,
    tickets: 180,
    vouchers: ["DRINK"],
    resaleFeePct: 5,
    resaleMarkupPct: 25,
    date: "2027-01-23T23:00:00-03:00",
    payout: "2027-01-26T00:00:00-03:00",
  },
  {
    slug: "brief-orbit",
    name: "Brief Orbit",
    location: "South Lookout Rooftop, La Plata",
    description:
      "An open-air screening of six science fiction shorts, plus a talk with the filmmakers. Doors open at 8:30 PM and the screening starts at 9:00 PM.\n\nBring a blanket for the rooftop screening.",
    priceAda: 8,
    tickets: 120,
    vouchers: [],
    resaleFeePct: 3,
    resaleMarkupPct: 10,
    date: "2027-02-06T20:30:00-03:00",
    payout: "2027-02-09T00:00:00-03:00",
  },
  {
    slug: "mutant-ink",
    name: "Mutant Ink",
    location: "The Weave Studio, Rosario",
    description:
      "An independent zine, illustration, and print fair with more than twenty publishers and a live screen printing demo. Open from 3:00 PM to 8:00 PM.\n\nEach ticket includes a voucher for a print from the fair.",
    priceAda: 6,
    tickets: 250,
    vouchers: ["PRINT"],
    resaleFeePct: 0,
    resaleMarkupPct: 0,
    date: "2027-02-21T15:00:00-03:00",
    payout: "2027-02-24T00:00:00-03:00",
  },
  {
    slug: "wild-crumb",
    name: "Wild Crumb",
    location: "Mill Courtyard, Mendoza",
    description:
      "A sourdough bread and specialty coffee market with dough kneading and coffee roasting demos. Open from 10:00 AM to 4:00 PM.\n\nEach ticket includes two vouchers, one for a bread tasting and one for a filter coffee.",
    priceAda: 12,
    tickets: 160,
    vouchers: ["BREAD", "COFFEE"],
    resaleFeePct: 5,
    resaleMarkupPct: 15,
    date: "2027-03-07T10:00:00-03:00",
    payout: "2027-03-10T00:00:00-03:00",
  },
  {
    slug: "ghost-arcade",
    name: "Ghost Arcade",
    location: "Reset Hall, Córdoba",
    description:
      "A retro gaming meetup with a one-on-one fighting game tournament and open-play arcade stations. Doors open at 6:00 PM.\n\nEach ticket includes a voucher for one arcade token.",
    priceAda: 14,
    tickets: 96,
    vouchers: ["ARCADE TOKEN"],
    resaleFeePct: 8,
    resaleMarkupPct: 20,
    date: "2027-03-20T18:00:00-03:00",
    payout: "2027-03-23T00:00:00-03:00",
  },
];

/** The demo events created on a public network, by slug (assets/demo/on-chain.json). */
export interface OnChainDemo {
  network: string;
  organizer: string;
  events: Record<string, string>;
}

// Same path from src/ (tests) and dist/ (production).
export const ON_CHAIN_DEMO_FILE = new URL("../assets/demo/on-chain.json", import.meta.url);

export async function readOnChainDemo(): Promise<OnChainDemo | null> {
  const text = await readFile(ON_CHAIN_DEMO_FILE, "utf8").catch(() => null);
  return text === null ? null : (JSON.parse(text) as OnChainDemo);
}

export function demoEventInput(e: DemoEvent, organizer: string, staff: CreateEventInput["staff"]): CreateEventInput {
  return {
    organizer,
    ticketPrice: BigInt(e.priceAda) * 1_000_000n,
    maxResaleSurcharge: e.resaleMarkupPct * 100,
    resaleFee: e.resaleFeePct * 100,
    maxTickets: e.tickets,
    vouchersPerTicket: e.vouchers.length,
    vouchers: e.vouchers.map(api.encodeVoucherCode),
    staff,
    eventDate: Date.parse(e.date),
    distributionDate: Date.parse(e.payout),
  };
}
