"use client";
// Interactive example: move the sales and the moment, and see who holds the money.
import { useState } from "react";
import { EXAMPLE, type Moment, moneyAt } from "@/lib/split";

const MOMENTS: { id: Moment; label: string; text: string }[] = [
  { id: "sale", label: "On sale", text: "Every sale goes straight to the escrow. The organizer can't touch it, and neither can Carrot." },
  { id: "payout", label: "Payout day", text: "The contract splits the escrow with the shares set when the event was created." },
  { id: "cancelled", label: "Event cancelled", text: "The escrow is kept for the guests, who claim back the price of their tickets." },
];
const ada = (n: number) => `₳ ${n.toLocaleString("en-US")}`;

export function MoneyFlow() {
  const [moment, setMoment] = useState<Moment>("sale");
  const [tickets, setTickets] = useState(80);
  const money = moneyAt(moment, tickets);
  const current = MOMENTS.find((m) => m.id === moment)!;

  return (
    <div className="card money" data-moment={moment}>
      <div className="money-controls">
        <fieldset className="moments">
          <legend className="label">Moment</legend>
          <div className="choices">
            {MOMENTS.map((m) => (
              <label key={m.id}>
                <input type="radio" name="moment" checked={moment === m.id} onChange={() => setMoment(m.id)} />
                <span>{m.label}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <label className="money-range">
          <span className="row between">
            <span>Tickets sold</span>
            <strong>{tickets}</strong>
          </span>
          <input type="range" min={1} max={200} value={tickets} onChange={(e) => setTickets(Number(e.target.value))} />
        </label>
      </div>

      <div className="money-map">
        <div className={`money-node guests${money.guests ? " full" : ""}`} data-testid="guests">
          <span className="label">Guests</span>
          <strong>{money.guests ? ada(money.guests) : `${tickets} × ${ada(EXAMPLE.price)}`}</strong>
          <span className="small">{money.guests ? "to claim back" : "paid for tickets"}</span>
        </div>
        <div className="money-wire one" aria-hidden="true" />
        <div className={`money-node escrow${money.escrow ? " full" : ""}`} data-testid="escrow">
          <Lock open={moment !== "sale"} />
          <span className="label">Escrow</span>
          <strong>{ada(money.escrow)}</strong>
          <span className="small">{money.escrow ? "locked until payout day" : "nothing left inside"}</span>
        </div>
        <div className="money-wire two" aria-hidden="true" />
        <ul className="money-crew">
          {money.crew.map((c) => (
            <li key={c.name} data-testid={`crew-${c.name}`}>
              <span>
                {c.name} <span className="money-pct">{c.pct}%</span>
              </span>
              <strong>{ada(c.amount)}</strong>
              <span className="money-bar" style={{ width: moment === "payout" ? `${c.pct}%` : 0 }} aria-hidden="true" />
            </li>
          ))}
        </ul>
      </div>
      <p className="money-caption" role="status">
        {current.text}
      </p>
      <p className="small muted">
        Example with a ₳ {EXAMPLE.price} ticket. Platform and network fees are paid on top by the buyer and are not shown.
      </p>
    </div>
  );
}

function Lock({ open }: { open: boolean }) {
  return (
    <svg className="money-lock" data-open={open} width="44" height="44" viewBox="0 -8 48 54" aria-hidden="true">
      <path className="shackle" d="M15 22V15a9 9 0 0 1 18 0v17" fill="none" stroke="currentColor" strokeWidth="4" />
      <rect x="8" y="22" width="32" height="22" fill="currentColor" />
      <circle cx="24" cy="33" r="4" fill="#e3a814" />
    </svg>
  );
}
