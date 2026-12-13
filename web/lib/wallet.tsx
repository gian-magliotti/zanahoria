"use client";
// Wallet + session. Three ways in:
//  - a CIP-30 extension (Lace, Eternl, ...): sign the server nonce with signData;
//  - social login (UTXOS, Google/email): UTXOS creates a non-custodial wallet
//    and signs the same nonce in its popup;
//  - in mock mode only, a demo identity (no keys) to try every role locally.
import type { api } from "zanahoria-shared";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { http } from "./api";
import { googleWallet, rememberedWallet, waitForExtension } from "./reconnect";
import { sentTx } from "./sent-tx";
import { startSocialLogin, type PendingSocialLogin } from "./social-login";
import { CHAIN_MODE, NETWORK, NETWORK_ID, UTXOS_PROJECT_ID } from "./config";

interface Cip30Api {
  getNetworkId(): Promise<number>;
  getChangeAddress(): Promise<string>;
  getUtxos?(amount?: string, paginate?: { page: number; limit: number }): Promise<string[] | null>;
  /** Null when the wallet has no collateral set apart. */
  getCollateral?(params?: { amount?: string }): Promise<string[] | null>;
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
  signTx(tx: string): Promise<string>;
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

/** The last transaction sent, until it is dismissed. */
export interface SentTx {
  hash: string;
  state: "sent" | "confirmed" | "slow";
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
  /** Step 2 alternative: signs out of UTXOS so the next Continue with Google lets the user pick another account. */
  switchSocialAccount(): Promise<void>;
  /** Opens the on-ramp for social wallets (null when not available). */
  addFunds: (() => Promise<void>) | null;
  devLogin(pkh: string, displayName?: string): Promise<void>;
  logout(): Promise<void>;
  /** Connects the signed-in wallet again after a page reload. False if it can't without signing in. */
  reconnect(): Promise<boolean>;
  /** That reconnection is running by itself, right after a reload. */
  restoring: boolean;
  /**
   * Set while the Google wallet has to approve: `approve` opens its window (browsers
   * only allow it from a click) and is missing once the window is open.
   */
  approval: { approve?(): void; cancel(): void } | null;
  lastTx: SentTx | null;
  dismissTx(): void;
  refresh(): Promise<void>;
  /** Signs and submits a tx built by the CarrotClient. Mock mode needs no signature. */
  submit(txHex: string): Promise<string>;
  /** Adds this wallet's signature to a tx another party will submit (voucher redemption). */
  signPartial(txHex: string): Promise<string>;
}

function extensionSigning(w: Cip30Wallet, walletApi: Cip30Api, address: string): Signing {
  return {
    kind: "extension",
    name: w.name,
    address,
    txWallet: walletApi,
    signData: (a, p) => walletApi.signData(a, p),
    // Always "partial": Lace refuses any transaction that also spends from a contract
    // otherwise. Cardano still rejects it if a signature is missing.
    signTx: (tx) => walletApi.signTx(tx, true),
  };
}

type GoogleWallet = NonNullable<Awaited<ReturnType<typeof googleWallet>>>;

/** UTXOS gives this wallet no way to read the chain: its funds are read through our API. */
function googleSigning(w: GoogleWallet, address: string, name: string): Signing {
  return {
    kind: "social",
    name,
    address,
    txWallet: {
      getChangeAddress: async () => address,
      getUtxos: async () => (await import("./chain")).addressUtxos(address),
    },
    signData: (a, p) => w.signData(a, p),
    signTx: (tx) => w.signTx(tx, true),
  };
}

/** Ask UTXOS to drop its session on utxos.dev so the next Google login lets the user pick an account. */
async function disableSocialSession(): Promise<void> {
  if (!UTXOS_PROJECT_ID) return;
  const { openWindow } = await import("@utxos/sdk");
  if (typeof openWindow !== "function") return;
  await openWindow({ method: "disable", projectId: UTXOS_PROJECT_ID });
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
      setCip30(extensionSigning(w, walletApi, address));
      rememberedWallet.set(walletId);
    },
    [],
  );

  const [approval, setApproval] = useState<WalletState["approval"]>(null);
  /** Waits for the Google wallet's window. Closing it doesn't always reach us: the page must never wait forever. */
  const fromWindow = useCallback(async <T,>(answer: Promise<T>, cancelled: string): Promise<T> => {
    try {
      return await new Promise<T>((done, reject) => {
        answer.then(done, reject);
        setApproval({ cancel: () => reject(new Error(cancelled)) });
      });
    } finally {
      setApproval(null);
    }
  }, []);

  const connectSocial = useCallback(async () => {
    if (!UTXOS_PROJECT_ID) throw new Error("Google sign-in isn't available right now.");
    const { Web3Wallet } = await import("@utxos/sdk");
    let signing: Signing | null = null;
    const pending = await startSocialLogin({
      enable: async () => {
        const w = await fromWindow(Web3Wallet.enable({ networkId: NETWORK_ID as 0 | 1, projectId: UTXOS_PROJECT_ID }), "Sign-in cancelled.");
        const address = await w.cardano.getChangeAddressBech32();
        const email = w.getUser()?.email ?? undefined;
        signing = {
          ...googleSigning(w.cardano, address, email ?? "Social wallet"),
          onramp: async () => {
            await w.onramp({ chain: "cardano" });
          },
        };
        return { address, email, signData: (a: string, p: string) => fromWindow(w.cardano.signData(a, p), "Sign-in cancelled.") };
      },
      nonce: (address) => http.nonce(address),
      verify: (body) => http.verify(body),
    });
    setSocial({ pending, signing: signing! });
  }, [fromWindow]);

  const confirmSocial = useCallback(async () => {
    if (!social) throw new Error("Connect with Google first.");
    setUser(await social.pending.confirm());
    const { setBrowserWallet } = await import("./chain");
    setBrowserWallet(social.signing.txWallet);
    setCip30(social.signing);
    setSocial(null);
  }, [social]);

  const switchSocialAccount = useCallback(async () => {
    if (!UTXOS_PROJECT_ID) return;
    try {
      await fromWindow(disableSocialSession(), "Account switch cancelled.");
    } finally {
      setSocial(null);
    }
  }, [fromWindow]);

  const devLogin = useCallback(async (pkh: string, displayName?: string) => {
    setUser(await http.devLogin({ pkh, displayName }));
    const { setBrowserWallet } = await import("./chain");
    setBrowserWallet(null);
    setCip30(null);
  }, []);

  const reconnect = useCallback(async (): Promise<boolean> => {
    if (!user || user.loginType === "dev") return false;
    let signing: Signing | null = null;
    if (user.loginType === "social") {
      const w = await googleWallet(user.walletAddress);
      if (w) signing = googleSigning(w, user.walletAddress, user.email ?? "Social wallet");
    } else {
      const id = rememberedWallet.get();
      const w = id ? await waitForExtension(() => browserCardano()?.[id]) : undefined;
      if (!w) return false;
      const walletApi = await w.enable();
      const address = await walletApi.getChangeAddress();
      // The account chosen in the extension may have changed since: it must be the signed-in one.
      if ((await walletApi.getNetworkId()) === NETWORK_ID && address.slice(2, 58) === user.walletPkh) {
        signing = extensionSigning(w, walletApi, address);
      }
    }
    if (!signing) return false;
    const { setBrowserWallet } = await import("./chain");
    setBrowserWallet(signing.txWallet);
    setCip30(signing);
    return true;
  }, [user]);

  // A reload keeps the session but loses the wallet: connect it again, once.
  const tried = useRef(false);
  const [restoring, setRestoring] = useState(false);
  useEffect(() => {
    if (CHAIN_MODE === "mock" || loading || tried.current) return;
    tried.current = true;
    if (!user) return;
    setRestoring(true);
    void reconnect()
      .catch(() => false)
      .finally(() => setRestoring(false));
  }, [loading, user, reconnect]);

  const logout = useCallback(async () => {
    const isSocial = user?.loginType === "social" || cip30?.kind === "social" || social !== null;
    if (isSocial && UTXOS_PROJECT_ID) {
      // Open the UTXOS disable popup before awaiting the API so the browser allows it from the click.
      try {
        await fromWindow(disableSocialSession(), "Disconnect cancelled.");
      } catch {
        // Always complete Carrot sign-out even if the UTXOS popup was closed or blocked.
      }
    }
    await http.logout();
    rememberedWallet.clear();
    sentTx.clear();
    const { setBrowserWallet } = await import("./chain");
    setBrowserWallet(null);
    setUser(null);
    setCip30(null);
    setSocial(null);
  }, [user, cip30, social, fromWindow]);

  /** The Google wallet signs in a popup, and preparing the transaction can outlast the click that allows one. */
  const sign = useCallback(async (signing: Signing, txHex: string): Promise<string> => {
    if (signing.kind !== "social") return signing.signTx(txHex);
    const cancelled = "You cancelled the signature.";
    if (navigator.userActivation?.isActive === false) {
      try {
        await new Promise<void>((approve, reject) => setApproval({ approve, cancel: () => reject(new Error(cancelled)) }));
      } finally {
        setApproval(null);
      }
    }
    return fromWindow(signing.signTx(txHex), cancelled);
  }, [fromWindow]);

  const [lastTx, setLastTx] = useState<SentTx | null>(null);
  const dismissTx = useCallback(() => {
    sentTx.clear();
    setLastTx(null);
  }, []);
  /** Shows a sent transaction until it is in a block. */
  const follow = useCallback(async (hash: string) => {
    setLastTx({ hash, state: "sent" });
    const { waitForTx } = await import("./chain");
    const ok = await waitForTx(hash).catch(() => false);
    if (sentTx.read() === hash) sentTx.clear();
    setLastTx((t) => (t?.hash === hash ? { ...t, state: ok ? "confirmed" : "slow" } : t));
  }, []);
  // A reload in the middle of a purchase: keep following it.
  useEffect(() => {
    const hash = CHAIN_MODE === "mock" ? null : sentTx.read();
    if (hash) void follow(hash);
  }, [follow]);

  const submit = useCallback(
    async (txHex: string) => {
      const { applyWalletSignature, chain } = await import("./chain");
      if (CHAIN_MODE === "mock") return chain.submit(txHex);
      if (!cip30) throw new Error("Your wallet isn't connected. Connect it and try again.");
      const sig = await sign(cip30, txHex);
      const signedTxHex = await applyWalletSignature(txHex, sig);
      const txHash = await chain.submit(signedTxHex);
      sentTx.save(txHash);
      await follow(txHash);
      return txHash;
    },
    [cip30, sign, follow],
  );

  const signPartial = useCallback(
    async (txHex: string) => {
      if (CHAIN_MODE === "mock") return txHex;
      if (!cip30) throw new Error("Your wallet isn't connected. Connect it and try again.");
      const { applyWalletSignature } = await import("./chain");
      const witness = await sign(cip30, txHex);
      return applyWalletSignature(txHex, witness);
    },
    [cip30, sign],
  );

  const value = useMemo<WalletState>(
    () => ({
      user,
      loading,
      restoring,
      walletName: cip30?.name ?? (user?.loginType === "dev" ? "Demo identity" : null),
      networkWarning,
      connect,
      connectSocial,
      socialPending: social ? { email: social.pending.email } : null,
      confirmSocial,
      switchSocialAccount,
      addFunds: cip30?.onramp ?? null,
      devLogin,
      logout,
      reconnect,
      approval,
      lastTx,
      dismissTx,
      refresh,
      submit,
      signPartial,
    }),
    [user, loading, restoring, reconnect, approval, lastTx, dismissTx, cip30, networkWarning, connect, connectSocial, social, confirmSocial, switchSocialAccount, devLogin, logout, refresh, submit, signPartial],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWallet(): WalletState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useWallet outside WalletProvider");
  return v;
}

export const canUseDemo = CHAIN_MODE === "mock";
