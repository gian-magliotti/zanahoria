import type { api } from "zanahoria-shared";
import { describe, expect, it } from "vitest";
import { filterEvents, NO_FILTER } from "@/lib/event-filter";

const now = Date.UTC(2026, 11, 12);
const day = (n: number) => now + n * 86_400_000;
const ev = (name: string, o: Partial<api.EventDto>) =>
  ({ name, location: "Mar del Plata", description: null, status: "OnSale", ticketPrice: "10000000", maxTickets: 10, soldCount: 0, eventDate: day(3), ...o }) as api.EventDto;

const events = [
  ev("Late", { eventDate: day(20), ticketPrice: "5000000" }),
  ev("Soon", { eventDate: day(2), location: "Córdoba" }),
  ev("Full", { eventDate: day(4), soldCount: 10 }),
  ev("Gone", { eventDate: day(-2) }),
  ev("Off", { status: "Cancelled" }),
];
const names = (l: api.EventDto[]) => l.map((e) => e.name);
const run = (f: Partial<typeof NO_FILTER>) => names(filterEvents(events, { ...NO_FILTER, ...f }, now).upcoming);

describe("filterEvents", () => {
  it("separates upcoming from past and cancelled, soonest first", () => {
    const r = filterEvents(events, NO_FILTER, now);
    expect(names(r.upcoming)).toEqual(["Soon", "Full", "Late"]);
    expect(names(r.past)).toEqual(["Off", "Gone"]);
  });
  it("searches name and place, ignoring accents and case", () => {
    expect(run({ text: "cordoba" })).toEqual(["Soon"]);
    expect(run({ text: "late PLATA" })).toEqual(["Late"]);
  });
  it("filters by date and availability, and sorts by price", () => {
    expect(run({ when: "week" })).toEqual(["Soon", "Full"]);
    expect(run({ available: true })).toEqual(["Soon", "Late"]);
    expect(run({ sort: "price" })[0]).toBe("Late");
  });
});
