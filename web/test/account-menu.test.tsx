// Regression: people who sign in with an extension were shown as "lace", and nothing let them set a name.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  user: { displayName: null as string | null, email: null, walletAddress: "addr_test1qz9wxxxxghm25u", walletPkh: "ab" },
  updateMe: vi.fn(async () => {}),
  refresh: vi.fn(async () => {}),
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/events" }));
vi.mock("@/lib/config", () => ({ CHAIN_MODE: "real", NETWORK: "preprod" }));
vi.mock("@/lib/chain", () => ({ chain: { getPlatformConfig: async () => null } }));
vi.mock("@/lib/api", async (original) => ({ ...(await original<object>()), http: { myEvents: async () => null, updateMe: m.updateMe } }));
vi.mock("@/lib/wallet", () => ({ useWallet: () => ({ user: m.user, walletName: "lace", logout: vi.fn(), refresh: m.refresh }) }));

import { Header } from "@/components/header";

afterEach(cleanup);

it("shows the address instead of the extension's name, and lets them set theirs", async () => {
  render(<Header />);
  expect(screen.queryByText("lace")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /addr…hm25u|addr…ghm25u/ }));
  expect(screen.getByRole("menuitem", { name: /my transactions/i }).getAttribute("href")).toBe("/me/transactions");
  fireEvent.click(screen.getByRole("menuitem", { name: "Set my name" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Your name" }), { target: { value: " Ana " } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(m.refresh).toHaveBeenCalled());
  expect(m.updateMe).toHaveBeenCalledWith({ displayName: "Ana" });
  expect(screen.queryByRole("textbox")).toBeNull();
});
