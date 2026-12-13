// The CarrotClient the web uses. In mock mode it drives the backend's copy of
// L3's in-memory chain through /api/dev/chain, so the UI, the API checks and
// the history all see the same state. In real mode (L4.12) it lazily wires L3's
// `createCarrotClient` with the API's chain provider (or Yaci), the deployed
// `carrot.deployment.json`, and the connected browser wallet (CIP-30 or UTXOS).
import { api, type CarrotClient, CarrotError, type PlatformConfig } from "zanahoria-shared";
import { API_DOWN, parseJson } from "./api";
import { SpentFunds, withFreshFunds } from "./fresh-wallet";
import { honest } from "./honest-provider";
import { payoutAddress } from "./payout-address";
import {
  CHAIN_MODE,
  INDEXER_URL,
  NETWORK,
} from "./config";

async function post(path: string, body: string): Promise<string> {
  let res: Response;
  try {
    res = await fetch(`/api/dev/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "include",
      body,
    });
  } catch {
    throw new CarrotError("NETWORK", API_DOWN);
  }
  const text = await res.text();
  if (!res.ok) {
    const parsed = parseJson(text);
    if (parsed === undefined) throw new CarrotError("NETWORK", API_DOWN);
    const e = (parsed ?? {}) as { error?: string; message?: string | string[] };
    const msg = Array.isArray(e.message) ? e.message.join(", ") : e.message;
    throw new CarrotError(e.error ?? "INVALID_EVENT_STATE", msg ?? res.statusText);
  }
  return text;
}

const rpc = async <T>(path: string, method: string, args: unknown[]): Promise<T> =>
  api.fromWire<{ result: T }>(await post(path, api.toWire({ method, args }))).result;

function remoteMockClient(): CarrotClient {
  const client = {} as Record<string, unknown>;
  for (const m of api.CHAIN_RPC_METHODS) {
    client[m] = (...args: unknown[]) => rpc("chain", m, args);
  }
  client.verifyTicketQr = () => Promise.reject(new CarrotError("UNAUTHORIZED", "QRs are verified by the API"));
  return client as unknown as CarrotClient;
}

// ── real Cardano client (NEXT_PUBLIC_CARROT_CHAIN=real, L4.12) ──

/** The API a public provider speaks (Demeter speaks Blockfrost's). */
type ProviderKind = "koios" | "blockfrost";

type ResolvedDeployment = { deployment: unknown; indexerUrl: string | null; provider: ProviderKind };

type DeploymentResponse = {
  network: "preprod" | "preview" | "mainnet";
  deployment: unknown;
  indexerUrl?: string | null;
  provider?: ProviderKind;
};

let activeWallet: unknown = null;
const spent = new SpentFunds();
/** When this tab last sent a transaction or saw one confirmed. */
let actedAt = -Infinity;
let cachedClient: Promise<CarrotClient> | null = null;
let sharedClient: Promise<CarrotClient> | null = null;
let cachedDeployment: Promise<ResolvedDeployment> | null = null;

/** Bind or clear the connected browser wallet (CIP-30 API or UTXOS Mesh wallet). */
export function setBrowserWallet(wallet: unknown | null): void {
  activeWallet = wallet;
  cachedClient = null;
}

/** Clear cached real client / deployment (for tests). */
export function resetRealClient(): void {
  activeWallet = null;
  cachedClient = null;
  sharedClient = null;
  cachedDeployment = null;
  actedAt = -Infinity;
  spent.clear();
}

/**
 * Merge a wallet's `signTx` output into `unsignedTxHex`.
 * CIP-30 extensions return a CBOR witness-set map (`a1..bf`), whereas some
 * wallets (e.g. UTXOS) return a full 4-element CBOR transaction (`84...`).
 */
export async function applyWalletSignature(
  txHex: string,
  signedOrWitness: string,
): Promise<string> {
  const clean = signedOrWitness.trim().toLowerCase();
  if (clean.startsWith("84")) return clean;
  const { mergePartialWitnesses } = await import("zanahoria-off-chain");
  return mergePartialWitnesses(txHex, [clean]);
}

async function loadBrowserDeployment(): Promise<ResolvedDeployment> {
  if (!cachedDeployment) {
    cachedDeployment = (async () => {
      const { parseCarrotDeployment } = await import("zanahoria-off-chain");
      let res: Response;
      try {
        res = await fetch("/api/chain/deployment", { credentials: "include" });
      } catch {
        throw new CarrotError("NETWORK", API_DOWN);
      }
      if (!res.ok) {
        throw new CarrotError(
          "BLUEPRINT_MISSING",
          "No on-chain Carrot deployment found. Run `just -f off-chain/Justfile deploy`.",
        );
      }
      const body = (await res.json()) as DeploymentResponse;
      return {
        deployment: parseCarrotDeployment(JSON.stringify(body.deployment)),
        indexerUrl: INDEXER_URL || body.indexerUrl?.trim() || null,
        provider: body.provider ?? "koios",
      };
    })().catch((err) => {
      cachedDeployment = null;
      throw err;
    });
  }
  return cachedDeployment;
}

/**
 * The provider behind our API (/api/chain/provider), which holds its key: Koios
 * sends no CORS headers, so the browser can't call it. Mesh takes a base URL in
 * place of Koios's network.
 */
function providerThroughApi(offChain: OffChain, kind: ProviderKind, shared: boolean) {
  const origin = typeof window === "undefined" ? "http://localhost:3000" : window.location.origin;
  const url = `${origin}/api/chain/provider${shared ? "/shared" : ""}`;
  if (kind === "blockfrost") return honest(offChain.createBlockfrostProvider(url));
  const koios = honest(offChain.createCarrotProvider({ kind: "koios", network: url as unknown as "preprod", token: "" }));
  // The SDK asks for the chain's time the way Blockfrost knows it first, and Koios answers 404.
  const get = async (path: string) => {
    if (path !== "blocks/latest") return koios.get(path);
    const tip = (await koios.get("/tip")) as { block_time: number }[];
    return { time: tip[0]?.block_time };
  };
  return Object.assign(Object.create(koios) as typeof koios, { get });
}

type OffChain = typeof import("zanahoria-off-chain");

const browserProvider = (offChain: OffChain, d: Pick<ResolvedDeployment, "indexerUrl" | "provider">, shared = false) =>
  d.indexerUrl ? offChain.createCarrotProvider({ kind: "yaci", url: d.indexerUrl }) : providerThroughApi(offChain, d.provider, shared);

/**
 * Waits until a sent transaction is in a block, so what comes next sees its result.
 * False if it takes too long: it was sent anyway and may still be confirmed.
 */
export async function waitForTx(txHash: string, timeoutMs = 180_000, everyMs = 4_000): Promise<boolean> {
  const provider = browserProvider(await import("zanahoria-off-chain"), await loadBrowserDeployment());
  for (const end = Date.now() + timeoutMs; Date.now() < end; await new Promise((r) => setTimeout(r, everyMs))) {
    // Providers fail or answer nothing until they see the transaction.
    const outputs = await provider.fetchUTxOs(txHash).catch(() => []);
    if (outputs.length > 0) {
      actedAt = Date.now();
      return true;
    }
  }
  return false;
}

/** What an address can spend, for wallets that can't read the chain (Google's). */
export async function addressUtxos(address: string) {
  const provider = browserProvider(await import("zanahoria-off-chain"), await loadBrowserDeployment());
  return provider.fetchAddressUTxOs(address);
}

export interface RealBrowserClientOptions {
  wallet?: unknown;
  deployment?: unknown;
  indexerUrl?: string | null;
  providerKind?: ProviderKind;
  network?: "preprod" | "preview" | "mainnet";
  /** For showing, not for building: answers can be some seconds old (shared by the API). */
  shared?: boolean;
}

/**
 * Construct a real browser `CarrotClient` backed by `zanahoria-off-chain`
 * (the API's provider or a Yaci devnet + deployed blueprint + connected wallet).
 */
export async function initRealBrowserClient(
  opts: RealBrowserClientOptions = {},
): Promise<CarrotClient> {
  const offChain = await import("zanahoria-off-chain");
  const resolved = opts.deployment
    ? {
        deployment: offChain.parseCarrotDeployment(JSON.stringify(opts.deployment)),
        indexerUrl: opts.indexerUrl ?? (INDEXER_URL || null),
        provider: opts.providerKind ?? "koios",
      }
    : await loadBrowserDeployment();

  const net = opts.network ?? NETWORK;

  const provider = browserProvider(offChain, resolved, opts.shared);

  const networkInput = resolved.indexerUrl
    ? await offChain.resolveYaciDevnetNetwork(provider)
    : net;

  const wallet = (opts.wallet !== undefined ? opts.wallet : activeWallet) as
    | Parameters<typeof offChain.createCarrotClient>[0]["wallet"]
    | undefined;

  return offChain.createCarrotClient({
    provider,
    wallet: wallet
      ? withFreshFunds(
          wallet,
          spent,
          (address) => provider.fetchAddressUTxOs(address),
          (u) => offChain.locateUtxo(u as Parameters<typeof offChain.locateUtxo>[0]),
        )
      : undefined,
    network: networkInput,
    deployment: resolved.deployment as Parameters<typeof offChain.createCarrotClient>[0]["deployment"],
    resolveAddress: (pkh) => payoutAddress(pkh, net === "mainnet" ? 1 : 0),
  });
}

function getRealClient(): Promise<CarrotClient> {
  if (!cachedClient) {
    cachedClient = initRealBrowserClient().catch((err) => {
      cachedClient = null;
      throw err;
    });
  }
  return cachedClient;
}

function getSharedClient(): Promise<CarrotClient> {
  sharedClient ??= initRealBrowserClient({ shared: true, wallet: null }).catch((err) => {
    sharedClient = null;
    throw err;
  });
  return sharedClient;
}

/** What pages show. Everything else builds or sends transactions, and needs the chain as it is now. */
const SHOWN = new Set<string>(["listEvents", "getEvent", "getTicket", "getListedTickets", "getPlatformConfig", "quoteBuy", "quoteResale"]);
/** Whoever just did something sees it at once, instead of what others read before. */
const OWN_ACTION_MS = 60_000;

function realClientProxy(): CarrotClient {
  return new Proxy({} as CarrotClient, {
    get(_target, prop) {
      if (prop === "then" || typeof prop === "symbol") return undefined;
      return async (...args: unknown[]) => {
        if (prop === "submit") actedAt = Date.now();
        const client = await (SHOWN.has(prop) && Date.now() - actedAt > OWN_ACTION_MS ? getSharedClient() : getRealClient());
        const fn = (client as unknown as Record<string, (...a: unknown[]) => unknown>)[prop];
        if (typeof fn !== "function") {
          throw new CarrotError("VALIDATION_ERROR", `Unsupported CarrotClient method: ${prop}`);
        }
        const result = await fn.apply(client, args);
        if (prop === "submit") {
          const { spentOutRefs } = await import("zanahoria-off-chain");
          try {
            spent.add(spentOutRefs(args[0] as string));
          } catch {
            // It was sent anyway.
          }
        }
        return result;
      };
    },
  });
}

export const chain: CarrotClient = CHAIN_MODE === "mock" ? remoteMockClient() : realClientProxy();

/** Mock stand-in for the Settings propose/apply flow (admin portal). */
export const setMockPlatformConfig = (patch: Partial<PlatformConfig>) =>
  rpc<PlatformConfig>("platform", "setPlatformConfig", [patch]);
