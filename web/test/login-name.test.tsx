// An extension only shares its address, so the first sign-in asks for a name.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null,
  go: vi.fn(),
  updateMe: vi.fn(async () => {}),
  refresh: vi.fn(async () => {}),
}));
const router = { replace: m.go };
vi.mock("next/navigation", () => ({ useRouter: () => router, useSearchParams: () => new URLSearchParams("next=/me/tickets") }));
vi.mock("@/lib/api", async (original) => ({ ...(await original<object>()), http: { updateMe: m.updateMe } }));
vi.mock("@/lib/wallet", () => ({
  canUseDemo: false,
  DEMO_IDENTITIES: [],
  installedWallets: () => [],
  useWallet: () => ({ user: m.user, refresh: m.refresh }),
}));

import LoginPage from "@/app/login/page";

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);
const extension = { loginType: "extension", displayName: null, email: null };

it("asks for the name before going on", async () => {
  m.user = extension;
  render(<LoginPage />);
  expect(m.go).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: " Ana " } });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  await waitFor(() => expect(m.refresh).toHaveBeenCalled());
  expect(m.updateMe).toHaveBeenCalledWith({ displayName: "Ana" });
});

it("can be skipped", () => {
  m.user = extension;
  render(<LoginPage />);
  fireEvent.click(screen.getByRole("button", { name: "Not now" }));
  expect(m.go).toHaveBeenCalledWith("/me/tickets");
});

it.each([
  { ...extension, displayName: "Ana" },
  { loginType: "social", displayName: null, email: "ana@example.com" },
])("doesn't ask who already has one", (user) => {
  m.user = user;
  render(<LoginPage />);
  expect(m.go).toHaveBeenCalledWith("/me/tickets");
});
