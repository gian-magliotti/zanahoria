import type { api } from "zanahoria-shared";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { EventCard } from "@/components/event-card";
import { Hero } from "@/components/hero";
import { StatusBadge } from "@/components/ui";

afterEach(cleanup);

const event: api.EventDto = {
  eventPolicy: "ab".repeat(28),
  name: "Carrot Night",
  description: null,
  location: "Mar del Plata",
  imageUrl: null,
  ticketImageUrl: null,
  organizerPkh: "0a".repeat(28),
  onChain: true,
  status: "OnSale",
  ticketPrice: "25000000",
  maxTickets: 120,
  soldCount: 30,
  vouchersPerTicket: 2,
  vouchers: [],
  resaleFee: 500,
  maxResaleSurcharge: 2000,
  eventDate: Date.UTC(2026, 11, 20, 23),
  distributionDate: Date.UTC(2026, 11, 22),
  ticketSales: "750000000",
  staff: [],
};

describe("home", () => {
  it("renders the hero with the product promise", () => {
    render(<Hero />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toMatch(/tickets that pay/i);
    expect(screen.getByText(/Every sale waits in an escrow/i)).toBeTruthy();
  });

  it("renders an event card with price, sales and a link to the event", () => {
    render(<EventCard event={event} />);
    expect(screen.getByText("Carrot Night")).toBeTruthy();
    expect(screen.getByText("₳ 25")).toBeTruthy();
    expect(screen.getByText("30 / 120 sold")).toBeTruthy();
    expect(screen.getByRole("link").getAttribute("href")).toBe(`/events/${event.eventPolicy}`);
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("30");
  });

  it("labels statuses for humans", () => {
    render(<StatusBadge status="Distributing" />);
    expect(screen.getByText("Distributed")).toBeTruthy();
  });
});
