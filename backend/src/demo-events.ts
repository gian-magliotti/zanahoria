// Fictional events of the demo. Pictures: backend/assets/demo/<slug>-{cover,ticket}.jpg.
export interface DemoEvent {
  slug: string;
  name: string;
  location: string;
  description: string;
  priceAda: number;
  tickets: number;
  vouchers: number;
  resaleFeePct: number;
  resaleMarkupPct: number;
  /** Doors open / payout, Argentina time. */
  date: string;
  payout: string;
}

export const DEMO_EVENTS: DemoEvent[] = [
  {
    slug: "pulso-subsuelo",
    name: "Pulso Subsuelo",
    location: "Galpón Cero, Buenos Aires",
    description:
      "A techno night in a warehouse in Barracas, with three DJ sets and a live synthesizer set. Doors open at 23:00.\n\nYour ticket includes one voucher for water or a soft drink.",
    priceAda: 18,
    tickets: 180,
    vouchers: 1,
    resaleFeePct: 5,
    resaleMarkupPct: 25,
    date: "2027-01-23T23:00:00-03:00",
    payout: "2027-01-26T00:00:00-03:00",
  },
  {
    slug: "orbita-breve",
    name: "Órbita Breve",
    location: "Terraza Mirador Sur, La Plata",
    description:
      "Open-air cinema with six science fiction shorts and a talk with their directors. Doors open at 20:30, screening at 21:00.\n\nBring a blanket to watch from the terrace.",
    priceAda: 8,
    tickets: 120,
    vouchers: 0,
    resaleFeePct: 3,
    resaleMarkupPct: 10,
    date: "2027-02-06T20:30:00-03:00",
    payout: "2027-02-09T00:00:00-03:00",
  },
  {
    slug: "tinta-mutante",
    name: "Tinta Mutante",
    location: "Taller La Trama, Rosario",
    description:
      "A fair of zines, illustration and independent print with over twenty publishers and a live screen printing demo. From 15:00 to 20:00.\n\nYour ticket includes one voucher for a print from the fair.",
    priceAda: 6,
    tickets: 250,
    vouchers: 1,
    resaleFeePct: 0,
    resaleMarkupPct: 0,
    date: "2027-02-21T15:00:00-03:00",
    payout: "2027-02-24T00:00:00-03:00",
  },
  {
    slug: "miga-salvaje",
    name: "Miga Salvaje",
    location: "Patio del Molino, Mendoza",
    description:
      "A market of sourdough bread and specialty coffee, with kneading and roasting demos. From 10:00 to 16:00.\n\nYour ticket includes two vouchers: one for a bread tasting and one for a filter coffee.",
    priceAda: 12,
    tickets: 160,
    vouchers: 2,
    resaleFeePct: 5,
    resaleMarkupPct: 15,
    date: "2027-03-07T10:00:00-03:00",
    payout: "2027-03-10T00:00:00-03:00",
  },
  {
    slug: "jugada-fantasma",
    name: "Jugada Fantasma",
    location: "Sala Reinicio, Córdoba",
    description:
      "A retro video game meetup with a one-on-one fighting tournament and free-play arcade machines. Doors open at 18:00.\n\nYour ticket includes one voucher for an arcade token.",
    priceAda: 14,
    tickets: 96,
    vouchers: 1,
    resaleFeePct: 8,
    resaleMarkupPct: 20,
    date: "2027-03-20T18:00:00-03:00",
    payout: "2027-03-23T00:00:00-03:00",
  },
];
