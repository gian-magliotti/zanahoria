import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MoneyFlow } from "@/components/money-flow";
import { EXAMPLE, moneyAt } from "@/lib/split";

afterEach(cleanup);

describe("moneyAt", () => {
  it("never creates or loses ADA, whatever the moment and the sales", () => {
    for (const moment of ["sale", "payout", "cancelled"] as const)
      for (let tickets = 0; tickets <= 200; tickets++) {
        const m = moneyAt(moment, tickets);
        expect(m.guests + m.escrow + m.crew.reduce((s, c) => s + c.amount, 0)).toBe(tickets * EXAMPLE.price);
      }
  });
});

describe("MoneyFlow", () => {
  it("moves the money when the moment or the sales change", () => {
    render(<MoneyFlow />);
    fireEvent.change(screen.getByLabelText(/Tickets sold/), { target: { value: "100" } });
    expect(screen.getByTestId("escrow").textContent).toContain("2,500");
    fireEvent.click(screen.getByRole("radio", { name: "Payout day" }));
    expect(screen.getByTestId("escrow").textContent).toContain("₳ 0");
    expect(screen.getByTestId("crew-Door").textContent).toContain("₳ 250");
    expect(screen.getByTestId("crew-Organizer").textContent).toContain("₳ 1,375");
    fireEvent.click(screen.getByRole("radio", { name: "Event cancelled" }));
    expect(screen.getByTestId("guests").textContent).toContain("2,500");
  });
});
