// Data asked for when pointing at a link is what the page then uses.
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ myTickets: vi.fn(), event: vi.fn(), getTicket: vi.fn() }));
vi.mock("@/lib/api", async (original) => ({ ...(await original<object>()), http: { myTickets: m.myTickets, event: m.event } }));
vi.mock("@/lib/chain", () => ({ chain: { getTicket: m.getTicket } }));

import { ask, dataOf, keptData, myTicketsData, open, prefetch } from "@/lib/page-data";

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
});
afterEach(() => {
  vi.useRealTimers();
});

it("the page joins what the pointer already asked for, and asks again later", async () => {
  m.myTickets.mockResolvedValue("tickets");
  prefetch("/me/tickets", "ana");
  expect(await open(myTicketsData("ana"))).toBe("tickets");
  expect(await open(myTicketsData("ana"))).toBe("tickets");
  expect(m.myTickets).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(6_000);
  await open(myTicketsData("ana"));
  expect(m.myTickets).toHaveBeenCalledTimes(2);
});

it("keeps each account's data apart, and asks nothing private without one", async () => {
  m.myTickets.mockResolvedValue("hers");
  await ask(myTicketsData("eva"));
  expect(keptData(myTicketsData("eva"))).toBe("hers");
  expect(keptData(myTicketsData("leo"))).toBeNull();
  expect(dataOf("/me/tickets", null)).toEqual([]);
});

it("a slow answer doesn't replace a newer one", async () => {
  let slow!: (v: string) => void;
  m.myTickets.mockReturnValueOnce(new Promise((r) => (slow = r))).mockResolvedValueOnce("new");
  const old = ask(myTicketsData("sol"));
  vi.advanceTimersByTime(10);
  await ask(myTicketsData("sol"));
  slow("old");
  await old;
  expect(keptData(myTicketsData("sol"))).toBe("new");
});

it("knows what each page needs", () => {
  expect(dataOf("/me/tickets/abc/7", "ana").map((s) => s.key)).toEqual(["event:abc", "ticket:abc:7"]);
  expect(dataOf("/organizer/new", "ana")).toEqual([]);
});
