import type { EventView } from "zanahoria-shared";
import { expect, it, vi } from "vitest";
import { EventsCache } from "../src/events/events-cache.js";

const list = (n: number) => [{ soldCount: n }] as EventView[];

function setup() {
  let t = 1_000;
  const read = vi.fn<() => Promise<EventView[]>>();
  const cache = new EventsCache(read, () => t, () => 5_000, 120_000, 600_000);
  return { read, cache, pass: (ms: number) => void (t += ms) };
}

it("asks the chain once for visitors that come together or right after", async () => {
  const { read, cache, pass } = setup();
  read.mockResolvedValue(list(1));
  await Promise.all([cache.list(), cache.list()]);
  pass(4_000);
  await cache.list();
  expect(read).toHaveBeenCalledTimes(1);
});

it("answers at once with the last list while it reads the new one", async () => {
  const { read, cache, pass } = setup();
  read.mockResolvedValueOnce(list(1)).mockResolvedValueOnce(list(2));
  await cache.list();
  pass(6_000);
  expect(await cache.list()).toEqual(list(1));
  await vi.waitFor(async () => expect(await cache.list()).toEqual(list(2)));
  expect(read).toHaveBeenCalledTimes(2);
});

it("keeps showing the events if the provider fails, but not for long", async () => {
  const { read, cache, pass } = setup();
  read.mockResolvedValueOnce(list(1)).mockRejectedValue(new Error("down"));
  await cache.list();
  pass(60_000);
  expect(await cache.list()).toEqual(list(1));
  // Better old than an empty page, but not for long.
  expect(await cache.list()).toEqual(list(1));
  expect(await cache.current()).toEqual(list(1));
  pass(540_000);
  await expect(cache.list()).rejects.toThrow("down");
  await expect(cache.current()).rejects.toThrow("down");
});

it("one event's page waits for the new list instead of showing an old one", async () => {
  const { read, cache, pass } = setup();
  read.mockResolvedValueOnce(list(1)).mockResolvedValueOnce(list(2));
  await cache.current();
  pass(4_000);
  expect(await cache.current()).toEqual(list(1));
  pass(2_000);
  expect(await cache.current()).toEqual(list(2));
});

it("whoever changed something sees it, and so does the list", async () => {
  const { read, cache } = setup();
  read.mockResolvedValueOnce(list(1)).mockResolvedValueOnce(list(2));
  await cache.list();
  expect(await cache.refresh()).toEqual(list(2));
  expect(await cache.list()).toEqual(list(2));
});

it("a slow old answer doesn't replace a newer one", async () => {
  const { read, cache, pass } = setup();
  let slow!: (v: EventView[]) => void;
  read.mockReturnValueOnce(new Promise((r) => (slow = r))).mockResolvedValueOnce(list(2));
  const first = cache.refresh();
  pass(1_000);
  await cache.refresh();
  slow(list(1));
  await first;
  expect(await cache.list()).toEqual(list(2));
});
