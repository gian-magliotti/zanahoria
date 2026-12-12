// The CarrotClient the web uses. In mock mode it drives the backend's copy of
// L3's in-memory chain through /api/dev/chain, so the UI, the API checks and
// the history all see the same state. In real mode (L4.12) it lazily wires L3's
// `createCarrotClient` with Koios / Blockfrost / Yaci, the deployed
// `carrot.deployment.json`, and the connected browser wallet (CIP-30 or UTXOS).
import { api, type CarrotClient, CarrotError, type PlatformConfig } from "zanahoria-shared";
import { API_DOWN, parseJson } from "./api";
import {
  BLOCKFROST_PROJECT_ID,
  CARROT_DEPLOYMENT_JSON,
  CHAIN_MODE,
  CHAIN_PROVIDER,
  INDEXER_URL,
  KOIOS_API_KEY,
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
  // Demo identities have no CIP-30 wallet: the backend signs for the session's pkh.
  client.createTicketQr = async (_signer: unknown, policy: string, number: number) =>
    (JSON.parse(await post("ticket-qr", JSON.stringify({ policy, number }))) as { qr: string }).qr;
  client.verifyTicketQr = () => Promise.reject(new CarrotError("UNAUTHORIZED", "QRs are verified by the API"));
  return client as unknown as CarrotClient;
}

// ── real Cardano client (NEXT_PUBLIC_CARROT_CHAIN=real, L4.12) ──

type DeploymentResponse = {
  network: "preprod" | "preview" | "mainnet";
  deployment: unknown;
  indexerUrl?: string | null;
};

let activeWallet: unknown = null;
let cachedClient: Promise<CarrotClient> | null = null;
let cachedDeployment: Promise<{ deployment: unknown; indexerUrl: string | null }> | null = null;

/** Bind or clear the connected browser wallet (CIP-30 API or UTXOS Mesh wallet). */
export function setBrowserWallet(wallet: unknown | null): void {
  activeWallet = wallet;
  cachedClient = null;
}

/** Clear cached real client / deployment (for tests). */
export function resetRealClient(): void {
  activeWallet = null;
  cachedClient = null;
  cachedDeployment = null;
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

async function loadBrowserDeployment(): Promise<{ deployment: unknown; indexerUrl: string | null }> {
  if (!cachedDeployment) {
    cachedDeployment = (async () => {
      const { parseCarrotDeployment } = await import("zanahoria-off-chain");
      if (CARROT_DEPLOYMENT_JSON) {
        return {
          deployment: parseCarrotDeployment(CARROT_DEPLOYMENT_JSON),
          indexerUrl: INDEXER_URL || null,
        };
      }
      let res: Response;
      try {
        res = await fetch("/api/chain/deployment", { credentials: "include" });
      } catch {
        throw new CarrotError("NETWORK", API_DOWN);
      }
      if (!res.ok) {
        throw new CarrotError(
          "BLUEPRINT_MISSING",
          "No on-chain Carrot deployment found. Run `just -f off-chain/Justfile deploy` or set NEXT_PUBLIC_CARROT_DEPLOYMENT.",
        );
      }
      const body = (await res.json()) as DeploymentResponse;
      return {
        deployment: parseCarrotDeployment(JSON.stringify(body.deployment)),
        indexerUrl: INDEXER_URL || body.indexerUrl?.trim() || null,
      };
    })().catch((err) => {
      cachedDeployment = null;
      throw err;
    });
  }
  return cachedDeployment;
}

export interface RealBrowserClientOptions {
  wallet?: unknown;
  deployment?: unknown;
  indexerUrl?: string | null;
  providerKind?: "koios" | "blockfrost";
  network?: "preprod" | "preview" | "mainnet";
  koiosApiKey?: string;
  blockfrostProjectId?: string;
}

/**
 * Construct a real browser `CarrotClient` backed by `zanahoria-off-chain`
 * (Koios / Blockfrost / Yaci devnet + deployed blueprint + connected wallet).
 */
export async function initRealBrowserClient(
  opts: RealBrowserClientOptions = {},
): Promise<CarrotClient> {
  const offChain = await import("zanahoria-off-chain");
  const resolved = opts.deployment
    ? {
        deployment: offChain.parseCarrotDeployment(JSON.stringify(opts.deployment)),
        indexerUrl: opts.indexerUrl ?? (INDEXER_URL || null),
      }
    : await loadBrowserDeployment();

  const net = opts.network ?? NETWORK;
  const providerKind = opts.providerKind ?? CHAIN_PROVIDER;
  const koiosKey = opts.koiosApiKey ?? KOIOS_API_KEY;
  const bfKey = opts.blockfrostProjectId ?? BLOCKFROST_PROJECT_ID;

  const provider = resolved.indexerUrl
    ? offChain.createCarrotProvider({ kind: "yaci", url: resolved.indexerUrl })
    : providerKind === "blockfrost"
      ? (() => {
          if (!bfKey) {
            throw new CarrotError(
              "VALIDATION_ERROR",
              "NEXT_PUBLIC_BLOCKFROST_PROJECT_ID is required when NEXT_PUBLIC_CHAIN_PROVIDER=blockfrost.",
            );
          }
          return offChain.createBlockfrostProvider(bfKey);
        })()
      : offChain.createCarrotProvider(
          offChain.resolveProviderConfig({
            CARDANO_NETWORK: net,
            KOIOS_API_KEY: koiosKey,
          }),
        );

  const networkInput = resolved.indexerUrl
    ? await offChain.resolveYaciDevnetNetwork(provider)
    : net;

  const wallet = (opts.wallet !== undefined ? opts.wallet : activeWallet) as
    | Parameters<typeof offChain.createCarrotClient>[0]["wallet"]
    | undefined;

  return offChain.createCarrotClient({
    provider,
    wallet: wallet ?? undefined,
    network: networkInput,
    deployment: resolved.deployment as Parameters<typeof offChain.createCarrotClient>[0]["deployment"],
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

function realClientProxy(): CarrotClient {
  return new Proxy({} as CarrotClient, {
    get(_target, prop) {
      if (prop === "then" || typeof prop === "symbol") return undefined;
      return async (...args: unknown[]) => {
        const client = await getRealClient();
        const fn = (client as unknown as Record<string, (...a: unknown[]) => unknown>)[prop];
        if (typeof fn !== "function") {
          throw new CarrotError("VALIDATION_ERROR", `Unsupported CarrotClient method: ${prop}`);
        }
        return fn.apply(client, args);
      };
    },
  });
}

export const chain: CarrotClient = CHAIN_MODE === "mock" ? remoteMockClient() : realClientProxy();

/** Mock stand-in for the Settings propose/apply flow (admin portal). */
export const setMockPlatformConfig = (patch: Partial<PlatformConfig>) =>
  rpc<PlatformConfig>("platform", "setPlatformConfig", [patch]);
