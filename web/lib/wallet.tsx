"use client";
// Wallet + session. Three ways in:
//  - a CIP-30 extension (Lace, Eternl, ...): sign the server nonce with signData;
//  - social login (UTXOS, Google/email): UTXOS creates a non-custodial wallet
//    and signs the same nonce in its popup;
//  - in mock mode only, a demo identity (no keys) to try every role locally.
import type { api, DataSigner } from "zanahoria-shared";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { http } from "./api";
import { startSocialLogin, type PendingSocialLogin } from "./social-login";
import { CHAIN_MODE, NETWORK, NETWORK_ID, UTXOS_PROJECT_ID } from "./config";

interface Cip30Api {
  getNetworkId(): Promise<number>;
  getChangeAddress(): Promise<string>;
  getUtxos?(amount?: string, paginate?: { page: number; limit: number }): Promise<string[] | undefined>;
  getCollateral?(params?: { amount?: string }): Promise<string[] | undefined>;
  signData(addr: string, payload: string): Promise<{ signature: string; key: string }>;
  signTx(tx: string, partialSign?: boolean): Promise<string>;
  submitTx(tx: string): Promise<string>;
}
/** What both kinds of wallet give us: an address and CIP-8 / CIP-30 signing. */
interface Signing {
  kind: "extension" | "social";
  name: string;
  address: string;
  /** Raw CIP-30 API or Mesh wallet passed to L3's `createCarrotClient`. */
  txWallet: unknown;
  signData(addr: string, payload: string): Promise<{ signature: string; key: string }>;
  signTx(tx: string, partialSign?: boolean): Promise<string>;
  /** UTXOS only: opens the fiat on-ramp to add ADA to this wallet. */
  onramp?: () => Promise<void>;
}
interface Cip30Wallet {
  name: string;
  icon: string;
  apiVersion?: string;
  enable(): Promise<Cip30Api>;
}

function browserCardano(): Record<string, Cip30Wallet | undefined> | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as unknown as { cardano?: Record<string, Cip30Wallet | undefined> }).cardano;
}

export interface InstalledWallet {
  id: string;
  name: string;
  icon: string;
}

export function installedWallets(): InstalledWallet[] {
  const cardano = browserCardano();
  if (!cardano) return [];
  return Object.entries(cardano)
    .filter(([, w]) => w && typeof w.enable === "function" && typeof w.name === "string")
    .map(([id, w]) => ({ id, name: w!.name, icon: w!.icon }));
}

const utf8Hex = (s: string) => Array.from(new TextEncoder().encode(s), (b) => b.toString(16).padStart(2, "0")).join("");

/** Demo identities (mock chain only). The first three match the backend's seeded event. */
export const DEMO_IDENTITIES = [
  { label: "Organizer (demo event)", pkh: "0a".repeat(28) },
  { label: "Door staff (demo event)", pkh: "0b".repeat(28) },
  { label: "Bar staff (demo event)", pkh: "0c".repeat(28) },
  { label: "Participant A", pkh: "0d".repeat(28) },
  { label: "Participant B", pkh: "0e".repeat(28) },
  { label: "Platform admin", pkh: "00".repeat(28) },
];

interface WalletState {
  user: api.UserDto | null;
  loading: boolean;
  walletName: string | null;
  networkWarning: string | null;
  connect(walletId: string): Promise<void>;
  /** Social login through UTXOS (Google, email). Needs NEXT_PUBLIC_UTXOS_PROJECT_ID. */
  /** Google/email sign-in, step 1: opens the UTXOS popup (call from a click). */
  connectSocial(): Promise<void>;
  /** Set between the two steps: the social wallet is connected, sign-in not confirmed yet. */
  socialPending: { email?: string } | null;
  /** Step 2: opens the signing popup (call from a click) and signs in. */
  confirmSocial(): Promise<void>;
  /** Opens the on-ramp for social wallets (null when not available). */
  addFunds: (() => Promise<void>) | null;
  devLogin(pkh: string, displayName?: string): Promise<void>;
  logout(): Promise<void>;
  refresh(): Promise<void>;
  /** Signs a payload for QR codes (CIP-30 signData, or a dummy signature for demo identities). */
  signer: DataSigner;
  /** Signs and submits a tx built by the CarrotClient. Mock mode needs no signature. */
  submit(txHex: string, opts?: { partial?: boolean }): Promise<string>;
  /** Adds this wallet's signature to a tx another party will submit (voucher redemption). */
  signPartial(txHex: string): Promise<string>;
}

const Ctx = createContext<WalletState | null>(null);

export function WalletProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<api.UserDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [cip30, setCip30] = useState<Signing | null>(null);
  const [networkWarning, setNetworkWarning] = useState<string | null>(null);
  const [social, setSocial] = useState<{ pending: PendingSocialLogin; signing: Signing } | null>(null);

  const refresh = useCallback(async () => {
    try {
      setUser(await http.me());
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const connect = useCallback(
    async (walletId: string) => {
      const w = browserCardano()?.[walletId];
      if (!w) throw new Error("wallet not found");
      const walletApi = await w.enable();
      const net = await walletApi.getNetworkId();
      if (net !== NETWORK_ID) {
        const msg = `Your wallet is on ${net === 1 ? "mainnet" : "a testnet"}; switch it to ${NETWORK}.`;
        setNetworkWarning(msg);
        throw new Error(msg);
      }
      setNetworkWarning(null);
      const address = await walletApi.getChangeAddress();
      const { nonce, message } = await http.nonce(address);
      const sig = await walletApi.signData(address, utf8Hex(message));
      setUser(await http.verify({ address, nonce, signature: sig.signature, key: sig.key, loginType: "extension" }));
      const { setBrowserWallet } = await import("./chain");
      setBrowserWallet(walletApi);
      setCip30({
        kind: "extension",
        name: w.name,
        address,
        txWallet: walletApi,
        signData: (a, p) => walletApi.signData(a, p),
        signTx: (tx, partial) => walletApi.signTx(tx, Boolean(partial)),
      });
    },
    [],
  );

  const connectSocial = useCallback(async () => {
    if (!UTXOS_PROJECT_ID) throw new Error("Google sign-in isn't available right now.");
    const { Web3Wallet } = await import("@utxos/sdk");
    let signing: Signing | null = null;
    const pending = await startSocialLogin({
      enable: async () => {
        const w = await Web3Wallet.enable({ networkId: NETWORK_ID as 0 | 1, projectId: UTXOS_PROJECT_ID });
        const address = await w.cardano.getChangeAddressBech32();
        const email = w.getUser()?.email ?? undefined;
        signing = {
          kind: "social",
          name: email ?? "Social wallet",
          address,
          txWallet: w.cardano,
          signData: (a, p) => w.cardano.signData(a, p),
          signTx: (tx, partial) => w.cardano.signTx(tx, partial),
          onramp: async () => {
            await w.onramp({ chain: "cardano" });
          },
        };
        return { address, email, signData: (a: string, p: string) => w.cardano.signData(a, p) };
      },
      nonce: (address) => http.nonce(address),
      verify: (body) => http.verify(body),
    });
    setSocial({ pending, signing: signing! });
  }, []);

  const confirmSocial = useCallback(async () => {
    if (!social) throw new Error("Connect with Google first.");
    setUser(await social.pending.confirm());
    const { setBrowserWallet } = await import("./chain");
    setBrowserWallet(social.signing.txWallet);
    setCip30(social.signing);
    setSocial(null);
  }, [social]);

  const devLogin = useCallback(async (pkh: string, displayName?: string) => {
    setUser(await http.devLogin({ pkh, displayName }));
    const { setBrowserWallet } = await import("./chain");
    setBrowserWallet(null);
    setCip30(null);
  }, []);

  const logout = useCallback(async () => {
    await http.logout();
    const { setBrowserWallet } = await import("./chain");
    setBrowserWallet(null);
    setUser(null);
    setCip30(null);
  }, []);

  const signer: DataSigner = useMemo(
    () => ({
      signData: async (payloadHex: string) => {
        if (cip30) return cip30.signData(cip30.address, payloadHex);
        if (user?.loginType === "dev") return { signature: "demo", key: user.walletPkh };
        throw new Error("connect your wallet to sign");
      },
    }),
    [cip30, user],
  );

  const submit = useCallback(
    async (txHex: string, opts?: { partial?: boolean }) => {
      const { applyWalletSignature, chain } = await import("./chain");
      if (CHAIN_MODE === "mock") return chain.submit(txHex);
      if (!cip30) throw new Error("connect your wallet to sign");
      const sig = await cip30.signTx(txHex, opts?.partial ?? false);
      const signedTxHex = await applyWalletSignature(txHex, sig);
      return chain.submit(signedTxHex);
    },
    [cip30],
  );

  const signPartial = useCallback(
    async (txHex: string) => {
      if (CHAIN_MODE === "mock") return txHex;
      if (!cip30) throw new Error("connect your wallet to sign");
      const { applyWalletSignature } = await import("./chain");
      const witness = await cip30.signTx(txHex, true);
      return applyWalletSignature(txHex, witness);
    },
    [cip30],
  );

  const value = useMemo<WalletState>(
    () => ({
      user,
      loading,
      walletName: cip30?.name ?? (user?.loginType === "dev" ? "Demo identity" : null),
      networkWarning,
      connect,
      connectSocial,
      socialPending: social ? { email: social.pending.email } : null,
      confirmSocial,
      addFunds: cip30?.onramp ?? null,
      devLogin,
      logout,
      refresh,
      signer,
      submit,
      signPartial,
    }),
    [user, loading, cip30, networkWarning, connect, connectSocial, social, confirmSocial, devLogin, logout, refresh, signer, submit, signPartial],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWallet(): WalletState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useWallet outside WalletProvider");
  return v;
}

export const canUseDemo = CHAIN_MODE === "mock";
