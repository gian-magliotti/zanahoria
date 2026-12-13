// What we just read from the public provider, shared by everyone who asks for it
// in the next seconds. Providers limit how much one can ask in a day, and pages
// that keep themselves up to date ask for the same thing over and over.

/**
 * How long a read is good for the others: about a block. While a transaction sent
 * from here is on its way it is much less, so whoever sent it sees the result.
 */
export class SharingTime {
  private lastSent = -Infinity;

  constructor(
    private readonly now: () => number = Date.now,
    private readonly usualMs = 15_000,
  ) {}

  sent(): void {
    this.lastSent = this.now();
  }

  readonly ms = (): number => (this.now() - this.lastSent < 180_000 ? 2_000 : this.usualMs);
}

export class SharedReads<T> {
  private readonly reads = new Map<string, { at: number; answer: Promise<T> }>();

  constructor(
    private readonly forMs: () => number,
    private readonly now: () => number = Date.now,
    private readonly max = 100,
  ) {}

  /** The answer of a moment ago, or a new one. A failure isn't shared. */
  get(key: string, read: () => Promise<T>, good: (answer: T) => boolean = () => true): Promise<T> {
    const last = this.reads.get(key);
    return last && this.now() - last.at < this.forMs() ? last.answer : this.refresh(key, read, good);
  }

  /** Reads now, and leaves the answer for the others. */
  refresh(key: string, read: () => Promise<T>, good: (answer: T) => boolean = () => true): Promise<T> {
    const entry = { at: this.now(), answer: read() };
    this.reads.delete(key); // so the map keeps the order they were read in
    this.reads.set(key, entry);
    const forget = () => void (this.reads.get(key) === entry && this.reads.delete(key));
    entry.answer.then((a) => void (good(a) || forget()), forget);
    for (const old of this.reads.keys()) {
      if (this.reads.size <= this.max) break;
      this.reads.delete(old);
    }
    return entry.answer;
  }
}
