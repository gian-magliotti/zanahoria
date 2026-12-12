// Regression: UTXOS's card on-ramp (Mercuryo) buys real ADA, so on testnets its
// window answers "Unsupported Cardano method: cardano-onramp". On testnets the
// app offers only the faucet, with the address to paste there.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const net = vi.hoisted(() => ({ NETWORK: "preprod" as string }));
vi.mock("@/lib/config", () => ({
  CHAIN_MODE: "real",
  get NETWORK() {
    return net.NETWORK;
  },
}));
vi.mock("@/lib/wallet", () => ({
  useWallet: () => ({
    user: { loginType: "social", walletAddress: "addr_test1qxyz" },
    addFunds: async () => {},
  }),
}));

import { AddFunds } from "@/components/add-funds";

afterEach(cleanup);

describe("add funds", () => {
  it("on preprod: no card on-ramp, the faucet and the address to paste", () => {
    net.NETWORK = "preprod";
    render(<AddFunds />);
    expect(screen.queryByRole("button", { name: /card/i })).toBeNull();
    expect(screen.getByRole("link", { name: /faucet/i })).toBeTruthy();
    expect(screen.getByText("addr_test1qxyz")).toBeTruthy();
  });

  it("on mainnet: the card on-ramp", () => {
    net.NETWORK = "mainnet";
    render(<AddFunds />);
    expect(screen.getByRole("button", { name: /add funds with a card/i })).toBeTruthy();
    expect(screen.queryByRole("link", { name: /faucet/i })).toBeNull();
  });
});
