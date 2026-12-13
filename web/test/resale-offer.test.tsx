// What a resale buyer sees: the price with everything in it.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { TicketView } from "zanahoria-shared";

vi.mock("@/lib/chain", () => ({
  chain: {
    quoteResale: async () => ({
      resalePrice: 12_000_000n,
      organizerFee: 900_000n,
      platformFee: 180_000n,
      sellerPayout: 12_000_000n,
      feePadding: 669_070n,
      total: 13_749_070n,
    }),
  },
}));

import { ResaleOffer } from "@/app/events/[policy]/event-view";

const t = { eventPolicy: "e1".repeat(28), number: 37, owner: "ana", listed: 12_000_000n } as TicketView;
afterEach(cleanup);

it("shows what the buyer pays in all", async () => {
  const onBuy = vi.fn();
  render(<ResaleOffer t={t} me="leo" busy={false} onBuy={onBuy} />);
  expect(await screen.findByText("₳ 13.75, fees included")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Buy" }));
  expect(onBuy).toHaveBeenCalledWith(t);
});

it("nobody buys their own ticket, and visitors are sent to sign in", async () => {
  const { rerender } = render(<ResaleOffer t={t} me="ana" busy={false} onBuy={vi.fn()} />);
  await screen.findByText("₳ 13.75, fees included");
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.getByText("Yours")).toBeTruthy();
  rerender(<ResaleOffer t={t} me={null} busy={false} onBuy={vi.fn()} />);
  expect(screen.getByRole("link", { name: "Sign in" })).toBeTruthy();
});
