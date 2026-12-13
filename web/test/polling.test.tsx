// A tab nobody is looking at doesn't ask again; it catches up when they come back.
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useLoad } from "@/lib/hooks";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
let hidden = false;
const look = (yes: boolean) => {
  hidden = !yes;
  document.dispatchEvent(new Event("visibilitychange"));
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("pauses while the tab is hidden", async () => {
  const load = vi.fn(async () => 1);
  const Page = () => createElement("p", null, useLoad(load, [], { pollMs: 1_000 }).data);
  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(createElement(Page)));
  await act(() => vi.advanceTimersByTimeAsync(1_000));
  expect(load).toHaveBeenCalledTimes(2);

  await act(async () => look(false));
  await act(() => vi.advanceTimersByTimeAsync(10_000));
  expect(load).toHaveBeenCalledTimes(2);
  await act(async () => look(true));
  expect(load).toHaveBeenCalledTimes(3);

  // A quick look at another tab asks for nothing.
  await act(async () => look(false));
  await act(async () => look(true));
  expect(load).toHaveBeenCalledTimes(3);
  await act(async () => root.unmount());
});
