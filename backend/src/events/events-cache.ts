// Remembers the on-chain events for a moment: the public provider takes about a
// second to answer, and the events page asks for the same list for every visitor.
import type { EventView } from "zanahoria-shared";

export class EventsCache {
  private last: { views: EventView[]; readAt: number } | null = null;
  private reading: Promise<EventView[]> | null = null;

  constructor(
    private readonly read: () => Promise<EventView[]>,
    private readonly now: () => number,
    /** Younger than this is served as is. */
    private readonly freshMs: () => number = () => 10_000,
    /** Younger than this is served while a new copy is read; older ones wait for it. */
    private readonly staleMs = 120_000,
    /** While the chain doesn't answer, the last list is better than none for this long. */
    private readonly keptMs = 30 * 60_000,
  ) {}

  /** The list, maybe a moment old. */
  async list(): Promise<EventView[]> {
    const age = this.last ? this.now() - this.last.readAt : Infinity;
    if (this.last && age < this.freshMs()) return this.last.views;
    this.reading ??= this.refresh().finally(() => (this.reading = null));
    if (this.last && age < this.staleMs) {
      this.reading.catch(() => {}); // the next visitor tries again
      return this.last.views;
    }
    return this.orKept(this.reading, age);
  }

  /** The list as it was at most `freshMs` ago, for who is looking at one event. */
  async current(): Promise<EventView[]> {
    const age = this.last ? this.now() - this.last.readAt : Infinity;
    if (this.last && age < this.freshMs()) return this.last.views;
    this.reading ??= this.refresh().finally(() => (this.reading = null));
    return this.orKept(this.reading, age);
  }

  private async orKept(reading: Promise<EventView[]>, age: number): Promise<EventView[]> {
    const kept = this.last;
    return reading.catch((e: unknown) => {
      if (kept && age < this.keptMs) return kept.views;
      throw e;
    });
  }

  /** Straight from the chain, for whoever just changed something. */
  async refresh(): Promise<EventView[]> {
    const readAt = this.now();
    const views = await this.read();
    // A slow answer never replaces one that was asked for later.
    if (!this.last || readAt >= this.last.readAt) this.last = { views, readAt };
    return views;
  }
}
