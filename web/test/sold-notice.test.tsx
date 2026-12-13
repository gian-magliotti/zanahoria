import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { api } from "zanahoria-shared";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("@/lib/config", () => ({ CHAIN_MODE: "real", NETWORK: "preprod" }));
import { SoldNotice } from "@/components/sold-notice";

const move = (action: api.TicketAction, txHash: string) =>
  ({ eventPolicy: "ab".repeat(28), eventName: "Basement Pulse", number: 19, action, txHash, updatedAt: "2026-12-12T00:00:00Z" }) as api.HistoryEntryDto;

afterEach(() => {
  cleanup();
  localStorage.clear();
});

it("tells the seller once that the ticket was resold", () => {
  const history = [move("resold", "cd".repeat(32)), move("listed", "ef".repeat(32))];
  render(<SoldNotice history={history} />);
  expect(screen.getByText(/You resold Basement Pulse #19/)).toBeTruthy();
  expect(screen.getByRole("link").getAttribute("href")).toBe(`https://preprod.cardanoscan.io/transaction/${"cd".repeat(32)}`);
  fireEvent.click(screen.getByRole("button", { name: "Got it" }));
  cleanup();
  render(<SoldNotice history={history} />);
  expect(screen.queryByText(/You resold/)).toBeNull();
});
