// What each page loads, remembered by this tab. Links ask for it when the pointer
// gets to them (components/prefetch.tsx), and going back to a page shows what it had
// while it asks again. Personal data is kept under its owner's key hash.
import type { TicketView } from "zanahoria-shared";
import { ApiError, http } from "./api";
import { chain } from "./chain";
import { loadEvents } from "./known-events";

export interface Source<T> {
  key: string;
  load: () => Promise<T>;
}

/** Younger than this, what we have is used as is: it was just asked for. */
const FRESH_MS = 5_000;

const kept = new Map<string, { data: unknown; askedAt: number }>();
const asking = new Map<string, Promise<unknown>>();

export const keptData = <T>(s: Source<T>): T | null => (kept.get(s.key)?.data as T | undefined) ?? null;

/** Asks now, whatever we have. */
export async function ask<T>(s: Source<T>): Promise<T> {
  const askedAt = Date.now();
  const going = s.load().then((data) => {
    // A slow answer never replaces one that was asked for later.
    if (askedAt >= (kept.get(s.key)?.askedAt ?? 0)) kept.set(s.key, { data, askedAt });
    return data;
  });
  asking.set(s.key, going);
  try {
    return await going;
  } finally {
    if (asking.get(s.key) === going) asking.delete(s.key);
  }
}

/** For a page that opens: joins a question already on its way, or uses an answer that just arrived. */
export async function open<T>(s: Source<T>): Promise<T> {
  const last = kept.get(s.key);
  if (last && Date.now() - last.askedAt < FRESH_MS) return last.data as T;
  return (asking.get(s.key) as Promise<T> | undefined) ?? ask(s);
}

export const eventsData = (): Source<Awaited<ReturnType<typeof http.events>>> => ({ key: "events", load: loadEvents });
export const eventData = (policy: string) => ({ key: `event:${policy}`, load: () => http.event(policy) });
/** A ticket in its owner's wallet is out of the contract's sight: our API remembers it. */
async function inWallet(policy: string, number: number): Promise<TicketView | null> {
  const mine = await http.myTickets().catch((e: unknown) => {
    if (e instanceof ApiError && e.status === 401) return null;
    throw e;
  });
  const t = mine?.current.find((x) => x.eventPolicy === policy && x.number === number && x.location === "wallet");
  if (!t) return null;
  return {
    eventPolicy: policy,
    number,
    owner: t.owner,
    organizer: "",
    currency: { policy: "", name: "" },
    originalPrice: BigInt(t.originalPrice),
    maxPrice: BigInt(t.maxPrice),
    resaleFee: 0,
    resaleClose: t.resaleClose,
    withdrawFrom: t.withdrawFrom,
    listed: null,
    vouchers: t.voucherTypes,
    vouchersRemaining: t.vouchers,
    suspicious: t.suspicious,
    withdrawn: true,
  };
}

export const ticketData = (policy: string, number: number) => ({
  key: `ticket:${policy}:${number}`,
  load: async () => (await chain.getTicket(policy, number)) ?? inWallet(policy, number),
});
export const myEventsData = (pkh: string) => ({ key: `my-events:${pkh}`, load: () => http.myEvents() });
export const myTicketsData = (pkh: string) => ({ key: `my-tickets:${pkh}`, load: () => http.myTickets() });
export const myTransactionsData = (pkh: string) => ({ key: `my-transactions:${pkh}`, load: () => http.myTransactions() });

/** What the page at `path` is going to ask for. */
export function dataOf(path: string, pkh: string | null): Source<unknown>[] {
  const [first, second, third, fourth] = path.split("/").filter(Boolean);
  if (first === "events") return [second ? eventData(second) : eventsData()];
  if (!pkh) return [];
  if (first === "organizer" && second !== "new") return [second ? eventData(second) : myEventsData(pkh)];
  if (first === "staff") return [second ? eventData(second) : myEventsData(pkh)];
  if (first === "me" && second === "transactions") return [myTransactionsData(pkh)];
  if (first === "me" && second === "tickets") {
    return third && fourth ? [eventData(third), ticketData(third, Number(fourth))] : [myTicketsData(pkh)];
  }
  return [];
}

export function prefetch(path: string, pkh: string | null): void {
  // If it fails, the page asks again and shows the error.
  for (const source of dataOf(path, pkh)) void open(source).catch(() => {});
}
