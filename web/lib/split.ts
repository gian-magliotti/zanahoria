// The worked example of "How it works": where the ticket money is at each moment.
export const EXAMPLE = {
  price: 25,
  crew: [
    { name: "Door", pct: 10 },
    { name: "Bar", pct: 15 },
    { name: "Sound", pct: 20 },
  ],
} as const;

export type Moment = "sale" | "payout" | "cancelled";

export interface Money {
  guests: number;
  escrow: number;
  crew: { name: string; pct: number; amount: number }[];
}

/** Ticket money in ADA. The organizer gets what the crew's percentages leave, like in the contract. */
export function moneyAt(moment: Moment, tickets: number): Money {
  const total = tickets * EXAMPLE.price;
  const paid = moment === "payout" ? total : 0;
  const crew = EXAMPLE.crew.map((c) => ({ ...c, amount: Math.floor((paid * c.pct) / 100) }));
  const rest = 100 - EXAMPLE.crew.reduce((sum, c) => sum + c.pct, 0);
  return {
    guests: moment === "cancelled" ? total : 0,
    escrow: moment === "sale" ? total : 0,
    crew: [...crew, { name: "Organizer", pct: rest, amount: paid - crew.reduce((sum, c) => sum + c.amount, 0) }],
  };
}
