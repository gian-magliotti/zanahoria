// Regression: renewing the code asked the wallet for a signature in a popup the
// browser blocks, so the guest lost the code at the door. Now the API gives it.
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ ticketCode: vi.fn(async () => ({ qr: "qr" })), drawn: vi.fn(async () => "data:image/png;base64,AA") }));
vi.mock("@/lib/api", async (real) => ({ ...(await real<object>()), http: { ticketCode: m.ticketCode } }));
vi.mock("qrcode", () => ({ default: { toDataURL: m.drawn } }));

import { ApiError, API_DOWN } from "@/lib/api";
import { QR_REFRESH_S, TicketQr } from "@/components/ticket-qr";

let hidden = false;
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  hidden = false;
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});
const pass = (seconds: number) => act(() => vi.advanceTimersByTimeAsync(seconds * 1000));
const shown = () => screen.queryByRole("img", { name: /QR for ticket 1/ });

it("renews itself while it is on screen", async () => {
  render(<TicketQr policy="ab" number={1} wrap={(qr) => `drink:${qr}`} />);
  await pass(1);
  expect(shown()).toBeTruthy();
  expect(m.drawn).toHaveBeenLastCalledWith("drink:qr", expect.anything());
  await pass(QR_REFRESH_S * 2);
  expect(m.ticketCode).toHaveBeenCalledTimes(3);
  expect(shown()).toBeTruthy();
});

it("without connection it hides the old code, says so and comes back alone", async () => {
  render(<TicketQr policy="ab" number={1} />);
  await pass(1);
  m.ticketCode.mockRejectedValue(new ApiError(0, API_DOWN));
  await pass(QR_REFRESH_S + 2);
  expect(shown()).toBeTruthy(); // still good
  await pass(15);
  expect(shown()).toBeNull();
  expect(screen.getByText(/trying again/i)).toBeTruthy();
  m.ticketCode.mockResolvedValue({ qr: "qr" });
  await pass(4);
  expect(shown()).toBeTruthy();
  expect(screen.queryByText(/trying again/i)).toBeNull();
});

it("a phone that was locked gets a new code as soon as it wakes up", async () => {
  render(<TicketQr policy="ab" number={1} />);
  await pass(1);
  hidden = true;
  await pass(300);
  expect(m.ticketCode).toHaveBeenCalledTimes(1);
  hidden = false;
  await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
  expect(m.ticketCode).toHaveBeenCalledTimes(2);
  expect(shown()).toBeTruthy();
});
