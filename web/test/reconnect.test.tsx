// Regression: after a page reload the session was kept but the wallet wasn't, and
// buying or creating failed at the last step ("A signing wallet is required…").
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const PKH = "a15ba584c068aa9e39062bf6e3c2d1cdea50eb51b685a3f4e7b6a9f7";
const ADDRESS = "addr_test1qzs4hfvycp52483eqc4ldc7z68x7558t2xmgtgl5u7m2nacmnyf4794nl087a54q3wsc7ncfkgxgkc0n5rpfmnfsqwvqqtv5tq";
const TX = "cd".repeat(32);

const m = vi.hoisted(() => ({
  user: null as object | null,
  setBrowserWallet: vi.fn(),
  addressUtxos: vi.fn(async () => ["utxo"]),
  submit: vi.fn(async () => "cd".repeat(32)),
  waitForTx: vi.fn(async () => true),
  initCardanoWallet: vi.fn(),
  enable: vi.fn((): Promise<unknown> => Promise.reject(new Error("no popup"))),
  openWindow: vi.fn(async () => ({ success: true, data: { method: "disable" } })),
  signTx: vi.fn(async () => "84aa"),
  push: vi.fn(),
  logout: vi.fn(async () => {}),
}));
vi.mock("@/lib/config", () => ({ CHAIN_MODE: "real", NETWORK: "preprod", NETWORK_ID: 0, UTXOS_PROJECT_ID: "project" }));
vi.mock("@/lib/api", async (original) => ({
  ...(await original<object>()),
  http: { me: async () => m.user ?? Promise.reject(new Error("signed out")), logout: m.logout },
}));
vi.mock("@/lib/chain", () => ({
  setBrowserWallet: m.setBrowserWallet,
  addressUtxos: m.addressUtxos,
  waitForTx: m.waitForTx,
  applyWalletSignature: async (_: string, signed: string) => signed,
  chain: { submit: m.submit },
}));
vi.mock("@utxos/sdk", () => ({ Web3Wallet: { initCardanoWallet: m.initCardanoWallet, enable: m.enable }, openWindow: m.openWindow }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: m.push }), usePathname: () => "/organizer/new" }));

import { WalletStatus } from "@/components/wallet-status";
import { useWallet, WalletProvider } from "@/lib/wallet";

function Page() {
  const w = useWallet();
  return (
    <>
      <p>wallet: {w.walletName ?? "none"}</p>
      <button onClick={() => void w.submit("84bb").catch(() => {})}>Buy</button>
      <button onClick={() => void w.connectSocial().catch((e: Error) => (document.title = e.message))}>Google</button>
      <button onClick={() => void w.logout()}>Sign out</button>
      <WalletStatus />
    </>
  );
}
const open = () => render(<WalletProvider><Page /></WalletProvider>);

const extension = (pkh: string) => {
  // Like Lace: it refuses to sign what spends from a contract unless the signature is partial.
  const signTx = async (tx: string, partial?: boolean) => {
    if (!partial) throw { code: 1, info: "The wallet does not have the secret key associated with some of the inputs or certificates." };
    return tx;
  };
  const api = { signTx, getNetworkId: async () => 0, getChangeAddress: async () => `00${pkh}${"11".repeat(28)}` };
  (window as unknown as { cardano: object }).cardano = { lace: { name: "Lace", icon: "", enable: async () => api } };
  return api;
};

beforeEach(() => {
  m.initCardanoWallet.mockImplementation(async () => ({ getChangeAddressBech32: async () => ADDRESS, signTx: m.signTx, signData: vi.fn() }));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  delete (window as unknown as { cardano?: object }).cardano;
  delete (navigator as unknown as { userActivation?: object }).userActivation;
});

describe("after a page reload", () => {
  it("keeps following the purchase that was being confirmed", async () => {
    sessionStorage.setItem("carrot:sent-tx", JSON.stringify({ hash: TX, at: Date.now() }));
    let confirm!: (ok: boolean) => void;
    m.waitForTx.mockImplementationOnce(() => new Promise<boolean>((done) => (confirm = done)));
    open();
    await screen.findByText("Sent to Cardano");
    await waitFor(() => expect(m.waitForTx).toHaveBeenCalledWith(TX));
    confirm(true);
    await screen.findByText("Confirmed on Cardano");
    expect(sessionStorage.getItem("carrot:sent-tx")).toBeNull();
  });

  it("brings back the Google wallet without a popup, reading its funds through our API", async () => {
    m.user = { loginType: "social", walletAddress: ADDRESS, walletPkh: PKH, email: "ana@example.com" };
    open();
    await screen.findByText("wallet: ana@example.com");
    expect(m.initCardanoWallet.mock.calls[0]![0].keyHashes.cardanoPubKeyHash).toBe(PKH);
    expect(screen.queryByText(/isn't connected/)).toBeNull();
    const wallet = m.setBrowserWallet.mock.calls[0]![0];
    expect(await wallet.getChangeAddress()).toBe(ADDRESS);
    expect(await wallet.getUtxos()).toEqual(["utxo"]);
    expect(m.addressUtxos).toHaveBeenCalledWith(ADDRESS);
  });

  it("brings back the extension used to sign in", async () => {
    m.user = { loginType: "extension", walletAddress: ADDRESS, walletPkh: PKH };
    localStorage.setItem("carrot.wallet", "lace");
    const api = extension(PKH);
    open();
    await screen.findByText("wallet: Lace");
    expect(m.setBrowserWallet).toHaveBeenCalledWith(api);
  });

  it("doesn't take another account of the extension; signing in again comes back here", async () => {
    m.user = { loginType: "extension", walletAddress: ADDRESS, walletPkh: PKH };
    localStorage.setItem("carrot.wallet", "lace");
    extension("22".repeat(28));
    open();
    fireEvent.click(await screen.findByRole("button", { name: /connect wallet/i }));
    await waitFor(() => expect(m.push).toHaveBeenCalledWith(`/login?next=${encodeURIComponent("/organizer/new")}`));
    expect(m.setBrowserWallet).not.toHaveBeenCalledWith(expect.objectContaining({ getChangeAddress: expect.anything() }));
  });
});

describe("sending a transaction", () => {
  it("Lace signs transactions that also spend from a contract", async () => {
    m.user = { loginType: "extension", walletAddress: ADDRESS, walletPkh: PKH };
    localStorage.setItem("carrot.wallet", "lace");
    extension(PKH);
    open();
    await screen.findByText("wallet: Lace");
    fireEvent.click(screen.getByText("Buy"));
    await screen.findByText("Confirmed on Cardano");
    expect(m.submit).toHaveBeenCalled();
  });

  it("asks for a click when the browser would block the popup, then links to Cardanoscan", async () => {
    m.user = { loginType: "social", walletAddress: ADDRESS, walletPkh: PKH, email: "ana@example.com" };
    Object.defineProperty(navigator, "userActivation", { value: { isActive: false }, configurable: true });
    open();
    await screen.findByText("wallet: ana@example.com");
    fireEvent.click(screen.getByText("Buy"));
    const approve = await screen.findByRole("button", { name: /open my wallet/i });
    expect(m.signTx).not.toHaveBeenCalled();
    fireEvent.click(approve);
    await screen.findByText("Confirmed on Cardano");
    expect(screen.getByRole("link", { name: /cardanoscan/i }).getAttribute("href")).toBe(`https://preprod.cardanoscan.io/transaction/${TX}`);
  });

  it("sends nothing if the signature is cancelled", async () => {
    m.user = { loginType: "social", walletAddress: ADDRESS, walletPkh: PKH, email: "ana@example.com" };
    Object.defineProperty(navigator, "userActivation", { value: { isActive: false }, configurable: true });
    open();
    await screen.findByText("wallet: ana@example.com");
    fireEvent.click(screen.getByText("Buy"));
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(m.submit).not.toHaveBeenCalled();
  });

  // Regression: the Google wallet's window was closed and the page kept waiting for it.
  it("can stop waiting for the wallet's window, and a late signature isn't sent", async () => {
    m.user = { loginType: "social", walletAddress: ADDRESS, walletPkh: PKH, email: "ana@example.com" };
    let late!: (tx: string) => void;
    m.signTx.mockImplementationOnce(() => new Promise((r) => (late = r)));
    open();
    await screen.findByText("wallet: ana@example.com");
    fireEvent.click(screen.getByText("Buy"));
    await screen.findByText("Waiting for your wallet");
    expect(screen.queryByRole("button", { name: /open my wallet/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    late("84aa");
    await new Promise((r) => setTimeout(r, 20));
    expect(m.submit).not.toHaveBeenCalled();
  });

  it("can stop waiting for the sign-in window too", async () => {
    m.user = null;
    m.enable.mockImplementationOnce(() => new Promise(() => {}));
    open();
    fireEvent.click(screen.getByText("Google"));
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(document.title).toBe("Sign-in cancelled."));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("disables the UTXOS session on sign-out so the next Google login lets the user pick an account", async () => {
    m.user = { loginType: "social", walletAddress: ADDRESS, walletPkh: PKH, email: "ana@example.com" };
    open();
    await screen.findByText("wallet: ana@example.com");
    fireEvent.click(screen.getByText("Sign out"));
    await waitFor(() => expect(m.logout).toHaveBeenCalled());
    expect(m.openWindow).toHaveBeenCalledWith({ method: "disable", projectId: "project" });
    await screen.findByText("wallet: none");
  });
});
