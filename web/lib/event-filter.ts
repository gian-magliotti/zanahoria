// What the events page shows: search, dates, availability and order.
import type { api } from "zanahoria-shared";

export type When = "any" | "week" | "month";
export type Sort = "date" | "price";
export interface EventFilter {
  text: string;
  when: When;
  available: boolean;
  sort: Sort;
}
export const NO_FILTER: EventFilter = { text: "", when: "any", available: false, sort: "date" };

const DAY = 86_400_000;
const WINDOW: Record<When, number> = { any: Infinity, week: 7 * DAY, month: 30 * DAY };
const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export const ticketsLeft = (e: api.EventDto): number | null =>
  e.maxTickets === null ? null : Math.max(0, e.maxTickets - (e.soldCount ?? 0));

/** Over: cancelled, already paid out, or its date has passed. */
export const isOver = (e: api.EventDto, now: number): boolean =>
  (e.status !== null && e.status !== "OnSale") || (e.eventDate !== null && e.eventDate < now);

export function filterEvents(events: api.EventDto[], f: EventFilter, now: number) {
  const words = plain(f.text).split(/\s+/).filter(Boolean);
  const matches = events.filter((e) => {
    const haystack = plain(`${e.name} ${e.location ?? ""} ${e.description ?? ""}`);
    return words.every((w) => haystack.includes(w));
  });
  const upcoming = matches
    .filter((e) => !isOver(e, now))
    .filter((e) => f.when === "any" || (e.eventDate !== null && e.eventDate - now <= WINDOW[f.when]))
    .filter((e) => !f.available || ticketsLeft(e) !== 0)
    .sort((a, b) =>
      f.sort === "price"
        ? Number(BigInt(a.ticketPrice ?? 0) - BigInt(b.ticketPrice ?? 0))
        : (a.eventDate ?? Infinity) - (b.eventDate ?? Infinity),
    );
  const past = matches.filter((e) => isOver(e, now)).sort((a, b) => (b.eventDate ?? 0) - (a.eventDate ?? 0));
  return { upcoming, past };
}
